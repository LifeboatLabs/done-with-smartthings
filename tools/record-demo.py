# python3 tools/record-demo.py
# Records the demo on the test page (pretend devices): /tmp/dwst-demo/done-with-smartthings-demo.mp4 (1080x1350,
# for posts) and images/demo.gif (for the README). Needs Playwright, Chrome and ffmpeg.
import datetime, os, subprocess, sys, time, urllib.request, shutil
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/tmp/dwst-demo'
PORT = 8792
BASE = f'http://127.0.0.1:{PORT}/tests/harness.html?dark'
shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--bind', '127.0.0.1', '--directory', ROOT],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(50):
    try: urllib.request.urlopen(BASE, timeout=1); break
    except Exception: time.sleep(0.1)

OVERLAY = r"""
(() => {
  const css = document.createElement('style');
  css.textContent = `
    #cap { position: fixed; left: 50%; bottom: 14px; transform: translateX(-50%); width: 480px; z-index: 10;
      background: rgba(0,0,0,.86); color: #fff; font: 600 19px/1.3 Roboto, system-ui, sans-serif; padding: 10px 16px;
      border-radius: 12px; text-align: center; transition: opacity .25s; box-shadow: 0 4px 24px rgba(0,0,0,.5); }
    #tag { position: fixed; right: 10px; top: 8px; z-index: 10; color: #ddd; background: rgba(0,0,0,.7);
      font: 500 11px Roboto, system-ui, sans-serif; padding: 4px 8px; border-radius: 6px; }
    #cur { position: fixed; z-index: 11; width: 22px; height: 22px; pointer-events: none; left: 0; top: 0;
      transition: transform .05s linear; }
    #cur.down svg { transform: scale(.85); }
    body { padding: 30px 10px 160px; }`;
  document.head.appendChild(css);
  const cap = document.createElement('div'); cap.id = 'cap'; document.body.appendChild(cap);
  const tag = document.createElement('div'); tag.id = 'tag'; tag.textContent = 'Test page with pretend devices'; document.body.appendChild(tag);
  const cur = document.createElement('div'); cur.id = 'cur';
  cur.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22"><path d="M3 2l7 19 2.5-7.5L20 11z" fill="#fff" stroke="#000" stroke-width="1.5" stroke-linejoin="round"/></svg>';
  document.body.appendChild(cur);
  addEventListener('mousemove', (e) => { cur.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; }, true);
  addEventListener('mousedown', () => cur.classList.add('down'), true);
  addEventListener('mouseup', () => cur.classList.remove('down'), true);
  window.caption = (t) => { cap.style.opacity = t ? 1 : 0; if (t) cap.textContent = t; };
})();
"""

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True)
    ctx = browser.new_context(viewport={'width': 540, 'height': 675}, device_scale_factor=2)
    page = ctx.new_page()
    cdp = ctx.new_cdp_session(page)
    frames = []
    def on_frame(params):
        frames.append((params['metadata']['timestamp'], params['data']))
        cdp.send('Page.screencastFrameAck', {'sessionId': params['sessionId']})
    cdp.on('Page.screencastFrame', on_frame)
    page.clock.set_fixed_time(datetime.datetime(2026, 11, 29, 14, 0))
    page.goto(BASE)
    page.wait_for_function('() => window.kit && window.kit.card')
    page.wait_for_selector('text=Take a snapshot')
    page.evaluate(OVERLAY)
    page.mouse.move(500, 600)
    cdp.send('Page.startScreencast', {'format': 'jpeg', 'quality': 92, 'maxWidth': 1080, 'maxHeight': 1350, 'everyNthFrame': 1})
    page.wait_for_timeout(300)

    def say(t, hold=0):
        page.evaluate('(t) => window.caption(t)', t)
        if hold: page.wait_for_timeout(hold)

    def click(locator, steps=25):
        box = locator.bounding_box()
        if box['y'] < 40 or box['y'] + box['height'] > 675 - 110:
            page.evaluate('(dy) => window.scrollBy({ top: dy, behavior: "smooth" })', box['y'] - 300)
            page.wait_for_timeout(900)
            box = locator.bounding_box()
        x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
        page.mouse.move(x, y, steps=steps)
        page.wait_for_timeout(250)
        page.mouse.down(); page.wait_for_timeout(90); page.mouse.up()

    def scroll_to(selector, block='start', wait=900):
        page.evaluate("""([sel, block]) => {
          const el = window.kit.card.shadowRoot.querySelector(sel);
          if (el) el.scrollIntoView({ behavior: 'smooth', block });
        }""", [selector, block])
        page.wait_for_timeout(wait)

    def scroll_by(dy, wait=900):
        page.evaluate('(dy) => window.scrollBy({ top: dy, behavior: "smooth" })', dy)
        page.wait_for_timeout(wait)

    say('SmartThings stops working in Home Assistant after 15 December unless you pay', 3400)
    say('Done With SmartThings: a free card that moves your devices to local control', 3200)
    say('1. Take a snapshot of every device, its names, rooms and automations')
    click(page.locator('button:has-text("Take a snapshot")'))
    page.wait_for_selector('text=Snapshot taken: 9 devices')
    page.wait_for_timeout(1600)
    # keep the Zigbee section in view: fold the others
    page.evaluate("() => { const c = window.kit.card; c._s.open = { zwave: false, matter: false, tv: false }; c._render(); }")
    scroll_to('details[data-kind="zigbee"]', 'start', 1200)
    say('2. Remove a device in the SmartThings app and add it to your own Zigbee', 2600)
    page.evaluate("""() => {
      const k = window.kit;
      k.ha.removeDevice(k.s.ids.motion.device.id);
      k.pair('zha', { name: 'LUMI motion sensor', manufacturer: 'LUMI', connections: [['zigbee', '00:15:8d:00:01:aa:bb:cc']] }, [
        { entity_id: 'binary_sensor.lumi_motion_sensor_motion', original_name: 'Motion', device_class: 'motion', state: 'off' },
        { entity_id: 'sensor.lumi_motion_sensor_battery', original_name: 'Battery', device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', state: '100' },
        { entity_id: 'sensor.lumi_motion_sensor_illuminance', original_name: 'Illuminance', device_class: 'illuminance', unit: 'lx', state_class: 'measurement', state: '30' },
      ]);
    }""")
    page.wait_for_selector('li.device:has-text("Hallway motion") >> text=Found: LUMI motion sensor')
    say('The card spots it by its Zigbee address', 2600)
    say('3. Review: it shows every change before anything happens')
    click(page.locator('li.device:has-text("Hallway motion") >> button:has-text("Review the move")'))
    page.wait_for_selector('text=What changes')
    scroll_to('.panel', 'start', 1500)
    page.wait_for_timeout(2000)
    scroll_to('.panel .box.good', 'start', 1200)
    page.wait_for_timeout(2600)
    say('4. Move it: same entity IDs, so history, dashboards and automations carry on')
    click(page.locator('.panel >> button:has-text("Move it")'))
    page.wait_for_selector('text=Moved to “LUMI motion sensor”')
    scroll_to('[data-focus="result"]', 'center', 1200)
    page.wait_for_timeout(2400)
    say('Undo is one click. Free, open source, in beta: make a backup first', 3200)
    say('github.com/LifeboatLabs/done-with-smartthings', 3400)
    page.wait_for_timeout(200)
    cdp.send('Page.stopScreencast')
    ctx.close(); browser.close()
server.terminate()

import base64
os.makedirs(OUT + '/f', exist_ok=True)
lines = []
for i, (ts, data) in enumerate(frames):
    name = f'{OUT}/f/{i:05d}.jpg'
    open(name, 'wb').write(base64.b64decode(data))
    dur = (frames[i + 1][0] - ts) if i + 1 < len(frames) else 2.0
    lines.append(f"file '{name}'\nduration {max(dur, 0.001):.4f}")
lines.append(f"file '{OUT}/f/{len(frames) - 1:05d}.jpg'")
open(OUT + '/list.txt', 'w').write('\n'.join(lines) + '\n')
print(len(frames), 'frames', round(frames[-1][0] - frames[0][0], 1), 's')
mp4 = OUT + '/done-with-smartthings-demo.mp4'
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', OUT + '/list.txt', '-vf',
                'scale=1080:1350:flags=lanczos,format=yuv420p', '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast',
                '-crf', '20', '-movflags', '+faststart', mp4], check=True)
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', mp4, '-vf',
                'fps=8,scale=432:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];'
                '[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', os.path.join(ROOT, 'images', 'demo.gif')], check=True)
print(mp4)
