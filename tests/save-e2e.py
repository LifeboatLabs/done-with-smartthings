# python3 tests/save-e2e.py   (Playwright, Chrome at /usr/bin/google-chrome or the CHROME environment variable)
# Drives the save page (docs/index.html) against a pretend SmartThings (tests/fixtures/smartthings).
import json
import os
import subprocess
import sys
import time
import urllib.request
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FIX = os.path.join(ROOT, 'tests', 'fixtures', 'smartthings')
PORT = 8792
BASE = f'http://127.0.0.1:{PORT}/docs/index.html'
CHROME = os.environ.get('CHROME', '/usr/bin/google-chrome')
SHOTS = os.environ.get('SHOTS')
CORS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Accept', 'Access-Control-Allow-Methods': 'GET, OPTIONS'}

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


def answer(url, auth, forbid=()):
    """The same answers as tests/fake-smartthings.js."""
    if auth != 'Bearer test-token':
        return 401, {'error': {'code': 'UnauthorizedError'}}
    u = urlparse(url)
    p = u.path[3:] if u.path.startswith('/v1/') else u.path
    q = parse_qs(u.query)
    name, part = None, None
    if p == '/locations':
        name = 'locations.json'
    elif p.startswith('/locations/') and p.endswith('/rooms'):
        name, part = f'rooms-{p.split("/")[2]}.json', 'rooms'
    elif p == '/devices':
        name = f'devices-{q.get("page", ["0"])[0]}.json'
    elif p == '/scenes':
        name, part = f'scenes-{q["locationId"][0]}.json', 'scenes'
    elif p == '/rules':
        name, part = f'rules-{q["locationId"][0]}.json', 'rules'
    if part in forbid:
        return 403, {'error': {'code': 'ForbiddenError'}}
    path = name and os.path.join(FIX, name)
    if not path or not os.path.exists(path):
        return 404, {'error': {'code': 'NotFoundError'}}
    with open(path, encoding='utf-8') as f:
        return 200, json.load(f)


def open_page(browser, mode='ok', forbid=(), width=1100, height=1400, mac=False, nov1=False, slow=False, deny_homes=False):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, accept_downloads=True,
                              user_agent=('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)' if mac else None))
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=f'http://127.0.0.1:{PORT}')
    page = ctx.new_page()
    page.errors, page.outside, page.api = [], [], []
    page.on('pageerror', lambda e: page.errors.append(str(e)))
    page.on('console', lambda m: m.type == 'error' and page.errors.append(m.text))

    def on_request(r):
        if r.url.startswith(f'http://127.0.0.1:{PORT}/'):
            return
        if r.url.startswith('https://api.smartthings.com/'):
            page.api.append((r.method, r.url, r.headers.get('authorization')))
        else:
            page.outside.append(r.url)
    page.on('request', on_request)

    def route(r):
        if mode == 'blocked':
            return r.abort('failed')
        if r.request.method == 'OPTIONS':
            return r.fulfill(status=204, headers=CORS)
        url = r.request.url
        if slow and '/devices' in url and not page.slowed:
            page.slowed = True  # once: too many requests, with no Retry-After the page can read
            return r.fulfill(status=429, headers=CORS, body='')
        if deny_homes and url.endswith('/locations'):
            return r.fulfill(status=403, headers=dict(CORS, **{'Content-Type': 'application/json'}),
                             body=json.dumps({'error': {'code': 'ForbiddenError', 'message': 'An API plan is required.'}}))
        status, body = answer(url, r.request.headers.get('authorization'), forbid)
        text = json.dumps(body)
        if nov1:  # next-page links written without /v1
            text = text.replace('https://api.smartthings.com/v1/devices', 'https://api.smartthings.com/devices')
        r.fulfill(status=status, headers=dict(CORS, **{'Content-Type': 'application/json'}), body=text)
    page.slowed = False
    page.route('https://api.smartthings.com/**', route)
    page.goto(BASE)
    page.wait_for_function('() => window.saveYourSetup')
    return page


def shot(page, name, full=True):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name), full_page=full)


def overflow(page):
    return page.evaluate('() => document.scrollingElement.scrollWidth - window.innerWidth')


try:
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True)

        # ---------- the page ----------
        page = open_page(browser)
        check('A the page says what it does', page.title() == 'Save your SmartThings setup' and 'Do it before 15 December 2026' in page.inner_text('.deadline'))
        csp = page.get_attribute('meta[http-equiv="Content-Security-Policy"]', 'content')
        check('A it can only connect to SmartThings', 'connect-src https://api.smartthings.com;' in csp, csp)
        check('A the token box hides what you type', page.get_attribute('#token', 'type') == 'password')
        check('A the token page link goes to SmartThings', page.get_attribute('a:has-text("SmartThings’ token page")', 'href') == 'https://account.smartthings.com/tokens')
        shot(page, 'save-top.png', full=False)

        # ---------- saving ----------
        page.fill('#token', 'test-token')
        page.click('#go')
        page.wait_for_selector('#result:not([hidden])')
        summary = page.inner_text('#summary')
        check('B it reads everything', summary == '11 devices in 6 rooms, 2 scenes and 1 routine, across 2 homes.', summary)
        check('B the token is cleared from the page', page.input_value('#token') == '')
        rooms = page.locator('.home').first.locator('.room h4').all_inner_texts()
        check('B rooms in order, loose devices last', rooms == ['Bedroom', 'Hallway', 'Kitchen', 'Living room', 'Utility', 'Not in a room'], rooms)
        washer = page.locator('.room:has-text("Utility") li').inner_text()
        check('B it says how each device connects', 'Samsung appliance (Wi-Fi)' in washer and 'Samsung Electronics DA_WM_TP2_20_COMMON' in washer, washer)
        motion = page.locator('.room li:has-text("Hallway motion")').inner_text()
        check('B Zigbee addresses are kept', 'Zigbee address 00:15:8d:00:01:aa:bb:cc' in motion, motion)
        check('B the kettle’s odd name shows as text', page.locator('.room li .device:text-is(\'=SUM(A1) "Kettle", plug\')').count() == 1)
        check('B scenes and routines are listed', 'Good night' in page.inner_text('.extras') and 'Hall light at night' in page.inner_text('.extras'))
        auths = {a for (_, _, a) in page.api}
        check('B every request carried the token, and only to SmartThings', auths == {'Bearer test-token'} and not page.outside, (auths, page.outside))
        gets = sorted({urlparse(u).path + ('?' + urlparse(u).query if urlparse(u).query else '') for (m, u, _) in page.api if m == 'GET'})
        check('B it asked for both pages of devices', '/v1/devices' in gets and '/v1/devices?page=1' in gets, gets)
        focused = page.evaluate('() => document.activeElement && document.activeElement.textContent')
        check('B focus moves to the results', focused == 'Your setup', focused)
        shot(page, 'save-result.png')

        with page.expect_download() as dl:
            page.click('#csv')
        csv_path = dl.value.path()
        with open(csv_path, encoding='utf-8') as f:
            csv = f.read()
        check('C the spreadsheet downloads', dl.value.suggested_filename.startswith('smartthings-setup-') and dl.value.suggested_filename.endswith('.csv'), dl.value.suggested_filename)
        check('C it opens in Excel and can’t run formulas', csv.startswith('﻿Home,Room,Device') and '"\'=SUM(A1) ""Kettle"", plug"' in csv, csv[:200])
        with page.expect_download() as dl:
            page.click('#json')
        with open(dl.value.path(), encoding='utf-8') as f:
            record = json.load(f)
        check('C the full record downloads', len(record['devices']) == 11 and len(record['rooms']) == 6 and record['version'], list(record))
        check('C it leaves out the home’s map position', all('latitude' not in l and 'longitude' not in l for l in record['locations']))
        check('H nothing was fetched from anywhere else', not page.outside, page.outside)
        check('H no errors on the page', not page.errors, page.errors)
        page.emulate_media(media='print')
        check('I printing shows the rooms, not the steps', page.locator('.room').first.is_visible() and not page.locator('#form').is_visible())
        page.emulate_media(media='screen')
        page.context.close()

        # ---------- some parts refused ----------
        page = open_page(browser, forbid=('rules',))
        page.fill('#token', 'test-token')
        page.click('#go')
        page.wait_for_selector('#result:not([hidden])')
        probs = page.inner_text('#problems')
        check('D a refused part is explained, and the rest is saved', 'Couldn’t read your routines' in probs and '11 devices' in page.inner_text('#summary'), probs)
        check('D the routines box says to note them down', 'Note yours down from the app.' in page.inner_text('.extras'))
        page.context.close()

        # ---------- SmartThings writes links differently, or asks to slow down ----------
        page = open_page(browser, nov1=True, slow=True)
        page.fill('#token', 'test-token')
        page.click('#go')
        page.wait_for_selector('#result:not([hidden])', timeout=20000)
        check('D next-page links without /v1 are followed', page.inner_text('#summary').startswith('11 devices'), page.inner_text('#summary'))
        check('D when SmartThings asks to slow down, it waits and carries on', page.slowed and '/devices' in ' '.join(u for (_, u, _) in page.api if u.endswith('/devices')))
        page.context.close()

        page = open_page(browser, deny_homes=True)
        page.fill('#token', 'test-token')
        page.click('#go')
        page.wait_for_function("() => document.querySelector('#status').textContent.length > 0 && !document.querySelector('#go').disabled")
        st = page.inner_text('#status')
        check('E SmartThings’ own words are shown, for a bug report', 'can’t see your homes' in st and 'SmartThings said: “An API plan is required.”' in st, st)
        page.context.close()

        # ---------- a wrong token ----------
        page = open_page(browser)
        page.fill('#token', 'nope')
        page.click('#go')
        page.wait_for_function("() => document.querySelector('#status').textContent.length > 0 && !document.querySelector('#go').disabled")
        st = page.inner_text('#status')
        check('E a wrong token says so', 'didn’t accept the token' in st and page.locator('#result').is_hidden(), st)
        page.fill('#token', '')
        page.click('#go')
        check('E an empty box asks for the token', page.inner_text('#status') == 'Paste your token first.')
        page.context.close()

        # ---------- the browser is blocked ----------
        page = open_page(browser, mode='blocked')
        page.fill('#token', 'test-token')
        page.click('#go')
        page.wait_for_selector('#blocked:not([hidden])')
        check('F if the browser is blocked, it offers the other way', page.locator('#windows').get_attribute('open') is not None and page.locator('#result').is_hidden())
        focused = page.evaluate('() => document.activeElement && document.activeElement.textContent')
        check('F focus moves to the explanation', focused == 'Your browser couldn’t reach SmartThings', focused)
        page.click('button[data-copy="windows-cmd"]')
        clip = page.evaluate('() => navigator.clipboard.readText()')
        check('F Copy copies the Windows commands', clip == page.evaluate('() => window.saveYourSetup.core.WINDOWS') and clip.startswith('& {'), clip[:60])
        shot(page, 'save-blocked.png')
        pages = []
        for n in ['locations', 'rooms-loc-home', 'rooms-loc-cottage', 'devices-0', 'devices-1', 'scenes-loc-home', 'rules-loc-home']:
            with open(os.path.join(FIX, n + '.json'), encoding='utf-8') as f:
                pages.append(json.load(f))
        saved = os.path.join('/tmp', 'smartthings-setup.json')
        with open(saved, 'w', encoding='utf-8-sig') as f:  # as Windows PowerShell writes it, with a UTF-8 mark
            json.dump({'pages': pages}, f)
        page.set_input_files('#blocked input[type=file]', saved)
        page.wait_for_selector('#result:not([hidden])')
        check('G the saved file opens', page.inner_text('#summary').startswith('11 devices in 6 rooms'), page.inner_text('#summary'))
        page.context.close()

        page = open_page(browser, mac=True, mode='blocked')
        page.fill('#token', 'test-token')
        page.click('#go')
        page.wait_for_selector('#blocked:not([hidden])')
        check('F on a Mac it shows the Mac way first', page.locator('#mac').get_attribute('open') is not None and page.locator('#windows').get_attribute('open') is None)
        page.context.close()

        # ---------- opening a file you saved before ----------
        page = open_page(browser)
        page.set_input_files('#drop input[type=file]', saved)
        page.wait_for_selector('#result:not([hidden])')
        check('G a file saved before opens from the bottom of the page', '11 devices' in page.inner_text('#summary'))
        bad = os.path.join('/tmp', 'not-smartthings.json')
        with open(bad, 'w') as f:
            f.write('hello')
        page.set_input_files('#drop input[type=file]', bad)
        page.wait_for_function("() => document.querySelector('#status').textContent.length > 0")
        check('G a wrong file says what to pick', 'Pick the file called smartthings-setup.json' in page.inner_text('#status'))
        page.context.close()

        # ---------- phones ----------
        page = open_page(browser, width=390, height=844)
        check('J nothing sticks out on a phone', overflow(page) <= 0, overflow(page))
        page.fill('#token', 'test-token')
        page.click('#go')
        page.wait_for_selector('#result:not([hidden])')
        check('J the results fit on a phone', overflow(page) <= 0, overflow(page))
        shot(page, 'save-phone.png')
        page.keyboard.press('Tab')
        ring = page.evaluate("() => getComputedStyle(document.activeElement).outlineStyle")
        check('J the keyboard focus is visible', ring == 'solid', ring)
        page.context.close()

        browser.close()
finally:
    server.terminate()

failed = [r for r in results if not r[1]]
print(f'\n{len(results) - len(failed)} of {len(results)} passed')
sys.exit(1 if failed else 0)
