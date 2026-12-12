# python3 tests/e2e.py   (Playwright, Chrome at /usr/bin/google-chrome or the CHROME environment variable)
# Drives the card on tests/harness.html, which gives it a pretend Home Assistant (tests/fake-ha.js).
import datetime
import os
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8791
BASE = f'http://127.0.0.1:{PORT}/tests/harness.html'
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
SHOTS = os.environ.get('SHOTS')  # set to a folder to save screenshots for the README

server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1', '--directory', ROOT],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(50):
    try:
        urllib.request.urlopen(BASE, timeout=1)
        break
    except Exception:
        time.sleep(0.1)

results = []


def check(name, ok, detail=''):
    results.append((name, bool(ok), detail))
    print(('ok   ' if ok else 'FAIL ') + name + ('' if ok else f'  {detail}'))


def open_page(browser, query='', width=900, height=1400):
    page = browser.new_page(viewport={'width': width, 'height': height})
    page.errors = []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and page.errors.append(m.text))
    page.outside = []
    page.on('request', lambda r: r.url.startswith(f'http://127.0.0.1:{PORT}/') or page.outside.append(r.url))
    page.clock.set_fixed_time(datetime.datetime(2026, 11, 28, 14, 2))
    page.goto(BASE + query)
    page.wait_for_function('() => window.kit && window.kit.card')
    return page


def card_text(page):
    return page.evaluate('() => window.kit.card.shadowRoot.textContent')


def shot(page, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.locator('done-with-smartthings-card').screenshot(path=os.path.join(SHOTS, name))


try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True)

        # ---------- first visit ----------
        page = open_page(browser)
        page.wait_for_selector('text=Take a snapshot')
        text = card_text(page)
        check('A the countdown says how long is left', '17 days left' in text, text[:200])
        check('A it says what it keeps', 'keeps their names, rooms,' in ' '.join(text.split()) and 'history and automations' in text)
        check('A it says what SmartThings said, with the source', page.locator('a:has-text("What SmartThings said")').first.get_attribute('href').startswith('https://community.smartthings.com/'))
        check('A it counts the SmartThings devices before the snapshot', 'record of your 9 SmartThings devices' in ' '.join(text.split()))
        check('A step 2 waits for the snapshot', 'Take the snapshot first.' in text)
        shot(page, 'start.png')

        # ---------- the snapshot ----------
        page.click('button:has-text("Take a snapshot")')
        page.wait_for_selector('text=Snapshot taken: 9 devices')
        saved = page.evaluate('() => window.kit.ha.userData.done_with_smartthings')
        check('B the snapshot is saved in Home Assistant', saved and len(saved['snapshot']['devices']) == 9)
        changes = page.evaluate("() => window.kit.ha.calls.filter(c => (c.type && /update|remove|expose/.test(c.type)) || c.rest === 'POST').length")
        check('B taking it changed nothing', changes == 0, changes)
        text = card_text(page)
        check('B it says when it was taken', 'Taken on 28 November 2026 at 14:02' in text, text[:600])
        check('B devices are sorted by kind', all(k in text for k in ['Zigbee devices (3 devices)', 'Z-Wave devices (1 device)', 'Matter devices (1 device)', 'Samsung TVs (1 device)', 'Samsung appliances (1 device)', 'Your SmartThings hub (1 device)']), text)
        check('B devices still in SmartThings say so', page.locator('li.device:has-text("Hallway motion") .status').inner_text() == 'Still in SmartThings')
        check('B things that can\'t move say so', 'Nothing to move' in page.locator('li.device:has-text("Guest mode")').text_content())
        appliances = page.locator('details[data-kind="appliance"]').text_content()
        lt_link = page.locator('details[data-kind="appliance"] a:has-text("About LocalThings")').get_attribute('href')
        check('B appliances point to LocalThings and say to keep them in SmartThings', 'Keep the appliance in the SmartThings app' in appliances and lt_link == 'https://github.com/mbillow/localthings', appliances)
        scenes = page.locator('details[data-kind="scenes"]').text_content()
        check('B SmartThings scenes are listed, to make again', 'Good night' in scenes and 'Samsung’s cloud' in scenes, scenes)
        with page.expect_download() as dl:
            page.click('button:has-text("Download a copy")')
        check('B a copy can be downloaded', dl.value.suggested_filename == 'smartthings-snapshot-2026-11-28.json', dl.value.suggested_filename)

        # ---------- a Zigbee sensor arrives on ZHA ----------
        page.evaluate("""() => {
          const k = window.kit;
          k.ha.removeDevice(k.s.ids.motion.device.id);
          k.pair('zha', { name: 'LUMI lumi.sensor_motion.aq2', manufacturer: 'LUMI', connections: [['zigbee', '00:15:8d:00:01:aa:bb:cc']] }, [
            { entity_id: 'binary_sensor.lumi_lumi_sensor_motion_aq2_motion', original_name: 'Motion', device_class: 'motion', state: 'off' },
            { entity_id: 'sensor.lumi_lumi_sensor_motion_aq2_battery', original_name: 'Battery', device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', state: '100' },
            { entity_id: 'sensor.lumi_lumi_sensor_motion_aq2_illuminance', original_name: 'Illuminance', device_class: 'illuminance', unit: 'lx', state_class: 'measurement', state: '30' },
          ]);
        }""")
        page.wait_for_selector('li.device:has-text("Hallway motion") >> text=Found: LUMI lumi.sensor_motion.aq2 (Same Zigbee address)')
        check('C the new device is spotted by itself', True)
        page.click('li.device:has-text("Hallway motion") >> button:has-text("Review the move")')
        page.wait_for_selector('text=What changes')
        sel = page.locator('select[aria-label="What takes over binary_sensor.hallway_motion"]')
        check('C entities are paired up', sel.input_value() != '' and 'lumi_lumi_sensor_motion_aq2_motion' in sel.locator('option:checked').inner_text())
        temp = page.locator('select[aria-label="What takes over sensor.hallway_motion_temperature"]')
        check('C what has no match is left alone', temp.input_value() == '')
        review = page.locator('.panel').inner_text()
        check('C it says what will change', 'The new device gets the name “Hallway motion” and the room Hallway.' in review, review)
        check('C it says what won\'t move', 'Not moved, because nothing on the new device matches: sensor.hallway_motion_temperature' in review, review)
        focused = page.evaluate('() => window.kit.card.shadowRoot.activeElement && window.kit.card.shadowRoot.activeElement.textContent')
        check('C focus moves to the review', focused and focused.startswith('Move “Hallway motion”'), focused)
        shot(page, 'review.png')
        if SHOTS:  # a shorter picture for the README: just the first kind open
            page.evaluate("""() => { const c = window.kit.card; c._s.open = { zwave: false, matter: false, tv: false, appliance: false }; c._render(); }""")
            page.locator('done-with-smartthings-card').screenshot(path=os.path.join(SHOTS, 'readme.png'))
            page.evaluate("""() => { const c = window.kit.card; c._s.open = {}; c._render(); }""")
        page.click('button:has-text("Move it")')
        page.wait_for_selector('text=Moved to “LUMI lumi.sensor_motion.aq2”')
        moved = page.evaluate("""() => {
          const e = window.kit.ha.entities.find(x => x.entity_id === 'binary_sensor.hallway_motion');
          const d = window.kit.ha.devices.find(x => x.id === (e && e.device_id));
          return e && { platform: e.platform, name: d.name_by_user, area: d.area_id };
        }""")
        check('D the move happened', moved == {'platform': 'zha', 'name': 'Hallway motion', 'area': 'hallway'}, moved)
        status = page.locator('li.device:has-text("Hallway motion") .status').inner_text()
        check('D the device shows as moved', status == 'Moved to LUMI lumi.sensor_motion.aq2 on 28 November 2026', status)
        check('D the move is remembered', page.evaluate('() => window.kit.ha.userData.done_with_smartthings.moves.length') == 1)
        check('D the finish step counts it', '1 of 7 devices moved' in ' '.join(card_text(page).split()))
        page.click('button:has-text("OK")')

        # ---------- undo ----------
        page.click('li.device:has-text("Hallway motion") >> button:has-text("Undo")')
        page.wait_for_selector('text=Undone.')
        back = page.evaluate("() => Boolean(window.kit.ha.entities.find(x => x.entity_id === 'binary_sensor.lumi_lumi_sensor_motion_aq2_motion'))")
        check('E undo puts the names back', back)
        page.wait_for_selector('li.device:has-text("Hallway motion") >> text=Found: LUMI')
        check('E after undo it can be moved again', True)

        # ---------- a device still in SmartThings ----------
        page.evaluate("""() => window.kit.pair('zwave', { name: 'Yale lock', identifiers: [['zwave_js', '3245146787-5-297:32769:1']] }, [
            { entity_id: 'lock.yale_lock', original_name: null, state: 'locked' }])""")
        page.wait_for_selector('li.device:has-text("Front door") >> text=Same Z-Wave model')
        page.click('li.device:has-text("Front door") >> button:has-text("Review the move")')
        page.wait_for_selector('text=It can’t move yet')
        check('F it waits while SmartThings still has the device', 'SmartThings still has “Front door”' in page.locator('.panel').inner_text())
        check('F the Move button is off', page.locator('button:has-text("Move it")').is_disabled())
        page.click('.panel >> button:has-text("Cancel")')

        # ---------- a Samsung appliance on LocalThings ----------
        page.evaluate("""() => {
          const k = window.kit;
          k.localThings({ id: k.s.ids.washer.stId, type: 'washer', model: 'WW90T554DAW', host: '192.168.1.50' }, [
            { entity_id: 'sensor.samsung_washer_ww90t554daw_machine_state', original_name: 'Machine state', state: 'stop' }]);
        }""")
        page.wait_for_selector('li.device:has-text("Washer") >> text=Same device ID')
        page.click('li.device:has-text("Washer") >> button:has-text("Review the move")')
        page.wait_for_selector('text=It can’t move yet')
        why = page.locator('.panel').inner_text()
        check('F an appliance on LocalThings is found, and waits without being removed from SmartThings', 'Keep it in the SmartThings app' in why and 'Remove it in the SmartThings app' not in why, why)
        page.click('.panel >> button:has-text("Cancel")')

        # ---------- picking a device by hand ----------
        page.evaluate("""() => {
          const k = window.kit;
          k.ha.removeDevice(k.s.ids.lamp.device.id);
          k.pair('matter', { name: 'Eve light strip' }, [{ entity_id: 'light.eve_light_strip', original_name: null, state: 'on' }]);
        }""")
        page.wait_for_selector('li.device:has-text("Desk lamp") >> text=Removed from SmartThings')
        page.click('li.device:has-text("Desk lamp") >> button:has-text("Pick it myself")')
        page.wait_for_selector('text=Which device is “Desk lamp” now?')
        options = page.locator('select[data-pick] option').all_inner_texts()
        check('G the list is newest first and has no SmartThings devices', options[0] == 'Eve light strip (Matter)' and not any('Kettle' in o for o in options), options)
        page.click('.panel >> button:has-text("Review the move")')
        page.wait_for_selector('text=Move “Desk lamp” to “Eve light strip”')
        check('G a picked device says so', 'You picked it' in page.locator('.panel').inner_text())
        page.click('.panel >> button:has-text("Move it")')
        page.wait_for_selector('text=Moved to “Eve light strip”')
        check('G it moves', page.evaluate("() => window.kit.ha.entities.find(x => x.entity_id === 'light.desk_lamp').platform") == 'matter')

        # ---------- a move that stops part way ----------
        page.evaluate("""() => {
          const k = window.kit;
          k.ha.removeDevice(k.s.ids.kettle.device.id);
          k.pair('zha', { name: 'SONOFF S26R2ZB', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
            { entity_id: 'switch.sonoff_s26r2zb', original_name: null, state: 'off' },
            { entity_id: 'sensor.sonoff_s26r2zb_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' }]);
        }""")
        page.wait_for_selector('li.device:has-text("Kettle plug") >> text=Found: SONOFF S26R2ZB')
        page.click('li.device:has-text("Kettle plug") >> button:has-text("Review the move")')
        page.wait_for_selector('text=“Kettle off when boiled”')
        check('K it lists the automations it will point at the new device', 'at the device itself, so it is pointed at the new one' in page.locator('.panel').inner_text())
        page.evaluate("""() => {
          const ha = window.kit.ha; const real = ha.rest.bind(ha);
          ha.rest = (m, p, b) => m === 'POST' ? Promise.reject({ body: { message: 'Message malformed: invalid trigger' } }) : real(m, p, b);
          window.kit.realRest = real;
        }""")
        page.click('.panel >> button:has-text("Move it")')
        page.wait_for_selector('text=Moved to “SONOFF S26R2ZB”')
        box = page.locator('[data-focus="result"]').inner_text()
        check('K an automation Home Assistant won\'t take is reported, and the move goes on',
              'wouldn’t take the changes to “Kettle off when boiled” (Message malformed: invalid trigger)' in box, box)
        check('K the row shows it moved', page.locator('li.device:has-text("Kettle plug") .status').inner_text().startswith('Moved to SONOFF S26R2ZB'))
        page.evaluate('() => { window.kit.ha.rest = window.kit.realRest; }')
        page.click('li.device:has-text("Kettle plug") >> button:has-text("Undo")')
        page.wait_for_selector('li.device:has-text("Kettle plug") >> text=Undone.')
        check('K and undone', page.evaluate("() => Boolean(window.kit.ha.entities.find(x => x.entity_id === 'switch.sonoff_s26r2zb'))"))

        check('H nothing was fetched from anywhere else', page.outside == [], page.outside)
        check('H no errors on the page', page.errors == [], page.errors)
        page.close()

        # ---------- someone who isn't an administrator ----------
        page = open_page(browser, '?user')
        page.wait_for_selector('text=Only an administrator can move devices')
        check('I non-administrators are told who can', page.evaluate("() => window.kit.ha.calls.length") == 0)
        page.close()

        # ---------- a phone, and the keyboard ----------
        # ---------- an older Home Assistant ----------
        page = open_page(browser, '?ha=2026.6.2')
        page.click('button:has-text("Take a snapshot")')
        page.wait_for_selector('text=Snapshot taken')
        check('I an older Home Assistant can still take the snapshot', True)
        check('I but it is asked to update before moving', 'Moving devices needs Home Assistant 2026.8 or later, and this is 2026.6.2.' in ' '.join(card_text(page).split()))
        check('I and the device buttons are off', page.locator('li.device:has-text("Kettle plug") >> button:has-text("Pick it myself")').is_disabled())
        page.close()

        # ---------- an Aladdin Connect garage door, from Genie's cloud ----------
        page = open_page(browser)
        page.evaluate("() => { window.FakeHAKit.aladdinDoor(window.kit.s, { name: 'Garage door' }); }")
        page.click('button:has-text("Take a snapshot")')
        page.wait_for_selector('text=Snapshot taken: 10 devices')
        others = page.locator('details[data-kind="cloud"]').text_content()
        check('L a garage door from Genie’s cloud is under devices from other brands', 'Devices from other brands (1 device)' in others, others[:300])
        hint = page.locator('li.device:has-text("Garage door") .note.brand')
        check('L it names Home Assistant’s own Aladdin Connect integration',
              'Home Assistant has its own Aladdin Connect integration' in hint.inner_text()
              and hint.locator('a').get_attribute('href') == 'https://www.home-assistant.io/integrations/aladdin_connect/', hint.inner_text())
        shot(page, 'aladdin-waiting.png')
        page.evaluate("""() => {
          const k = window.kit;
          k.ha.removeDevice(k.ha.devices.find(d => d.name === 'Garage door').id); // removed in the SmartThings app
          window.FakeHAKit.aladdinConnect(k.ha, [{ deviceId: 'b1c2d3e4f5', name: 'Garage door', cover: 'cover.garage_door_2', battery: 'sensor.garage_door_battery_2' }]);
        }""")
        page.wait_for_selector('li.device:has-text("Garage door") >> text=Found: Garage door (From its maker’s own integration)')
        check('L the door is spotted on Aladdin Connect by itself', True)
        check('L the hint goes once it’s found', page.locator('li.device:has-text("Garage door") .note.brand').count() == 0)
        page.click('li.device:has-text("Garage door") >> button:has-text("Review the move")')
        page.wait_for_selector('text=What changes')
        picked = page.locator('select[aria-label="What takes over cover.garage_door"] option:checked').inner_text()
        check('L the garage door is paired with the new one', 'cover.garage_door_2' in picked, picked)
        shot(page, 'aladdin-review.png')
        page.click('.panel >> button:has-text("Move it")')
        page.wait_for_selector('text=Moved to “Garage door”')
        after = page.evaluate("""() => {
          const ha = window.kit.ha;
          const c = ha.entities.find(x => x.entity_id === 'cover.garage_door');
          const b = ha.entities.find(x => x.entity_id === 'sensor.garage_door_battery');
          return { cover: c && c.platform, battery: b && b.platform, on: Boolean(b) && b.disabled_by === null };
        }""")
        check('L it moves, and the battery is turned on', after == {'cover': 'aladdin_connect', 'battery': 'aladdin_connect', 'on': True}, after)
        check('L no errors, and nothing fetched from anywhere else', page.errors == [] and page.outside == [], page.errors + page.outside)
        page.close()

        # ---------- a narrow card on a wide screen (a dashboard column) ----------
        page = open_page(browser, width=1200)
        page.add_style_tag(content='#board { max-width: 420px; }')
        page.wait_for_selector('text=Take a snapshot')
        page.click('button:has-text("Take a snapshot")')
        page.wait_for_selector('text=Snapshot taken')
        grow = page.evaluate("""() => getComputedStyle(window.kit.card.shadowRoot.querySelector('.row .grow')).flexBasis""")
        check('J a narrow card lays itself out like a phone', grow == '100%', grow)
        page.close()

        page = open_page(browser, '?dark', width=375, height=900)
        page.wait_for_selector('text=Take a snapshot')
        page.click('button:has-text("Take a snapshot")')
        page.wait_for_selector('text=Snapshot taken')
        wide = page.evaluate('() => document.documentElement.scrollWidth')
        check('J nothing sticks out on a phone', wide <= 375, wide)
        page.keyboard.press('Tab')
        ring = page.evaluate("""() => {
          const el = window.kit.card.shadowRoot.activeElement;
          return el ? getComputedStyle(el).outlineStyle : 'none';
        }""")
        check('J the keyboard focus is visible', ring not in ('none', ''), ring)
        shot(page, 'phone-dark.png')
        page.close()
        browser.close()
finally:
    server.terminate()

failed = [r for r in results if not r[1]]
print(f'\n{len(results) - len(failed)} of {len(results)} passed')
sys.exit(1 if failed else 0)
