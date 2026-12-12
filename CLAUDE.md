# Done With SmartThings: notes for Claude

A free Home Assistant dashboard card that moves SmartThings devices to Home Assistant's own Zigbee (ZHA, Zigbee2MQTT),
Z-Wave JS and Matter, and Samsung appliances to LocalThings (a community integration), keeping names, rooms, entity IDs,
history and automations. SmartThings stops working in Home Assistant after 15 December 2026 without its paid Developer
Plan. Installed from the Marketplace (formerly HACS) as a Dashboard repository. Part of Lifeboat Labs
(https://lifeboatlabs.github.io).

## Files
- `done-with-smartthings.js`: everything, one file. `core` (no browser APIs, so `tests/unit.test.js` runs it in Node):
  the snapshot, sorting devices into kinds, finding the new device, pairing entities, `planMove` (works out every change
  before anything changes), `run` and undo, saving. Then the card (`done-with-smartthings-card`), only in the browser.
- `tests/fake-ha.js`: a pretend Home Assistant written from Home Assistant's own code (config/entity_registry.py,
  recorder/entity_registry.py, search, smartthings/__init__.py). Keep it faithful: if Home Assistant behaves differently,
  change the fake first, then the card. `scenario()` is a home with one SmartThings device of every kind.
- `tests/harness.html`, `harness.js`, `harness.css`: the card on a page with the fake, Home Assistant's theme colours.
- `hacs.json`: `filename` must stay `done-with-smartthings.js`.
- `docs/`: the save page for people not on Home Assistant (GitHub Pages, from `/docs` on `main`). `save.js` is one file
  like the card: `core` (no browser APIs, tested in Node) then the page. It reads SmartThings with a token the person
  makes and saves a spreadsheet and the full answers. `core.WINDOWS` and `core.MAC` are the same requests as commands,
  for when the browser can't reach SmartThings. `tests/fake-smartthings.js` and `tests/fixtures/smartthings/` are a
  pretend SmartThings for its tests.

## Rules
- No build step, no dependencies, plain browser JavaScript.
- It only talks to the user's own Home Assistant (`hass.callWS`, `hass.callApi`). Never fetch anything else (a test checks).
- Read only until the person selects "Move it". Every change has an undo, except removing SmartThings leftovers.
- Remove old SmartThings entities, never rename them: removing keeps history under the entity ID.
- Never touch a device SmartThings still provides (it would come back as a copy): the plan blocks it.
- Samsung appliances must stay in the SmartThings app (removing one resets its Wi-Fi), so they only move once SmartThings
  stops providing them in Home Assistant. Never tell people to remove an appliance from SmartThings.
- Write for non-technical people: plain words, say what to do next. No jargon in the card (a test checks some words).
- The save page only connects to `api.smartthings.com` (its CSP, a test checks), never keeps the token, follows only
  SmartThings' own next-page links, and leaves out the home's map position. Spreadsheet cells can't start a formula.
- The Windows and Mac commands run as one block (`& { }`, `{ }`) so pasting them doesn't feed the next line into the
  token prompt. The Mac one is tested in bash with curl; PowerShell can't run here, so say so if asked.
- Every fact comes from an official source, linked in `core.LINKS` and the README. Update "Checked on" in the README.
- When the version changes, change it in the file's first comment, `core.VERSION` and the README (a test checks).

## Facts that will change (re-check these)
- SmartThings' notice (`core.LINKS.notice`): dates, the Developer Plan.
- SmartThings' personal tokens: SmartThings emailed that they stop working on 15 December 2026 without a paid plan.
  After that the save page can't read anything: say so on the page, or take it down.
- Whether browsers can call `api.smartthings.com` (someone reported CORS errors from May 2026). First real test, 30 Nov
  2026: a Reddit user (SAHorowitz) made a token with the scopes the page lists and it worked straight in the browser;
  the JSON and CSV looked right to them. Second, 12 Dec 2026: another Reddit user (Sethrymir) said it worked great and
  they downloaded the spreadsheet and the JSON (they didn't say whether in the browser or with the commands). Two
  accounts so far, so the page still says "not yet with many real accounts".
- Home Assistant's Marketplace (2026.11): how custom repositories are added, whether releases are needed.
- LocalThings (`core.LINKS.localthings`): which appliances it runs, whether its device ID is the SmartThings one, and
  its advice to keep appliances in SmartThings. `localThings()` in tests/fake-ha.js follows its 0.40 code.
- Aladdin Connect (`core.BRANDS`, `core.LINKS.aladdin`): the maker name SmartThings gives these doors isn't documented,
  so the card looks for "Aladdin" or "Genie". `aladdinDoor()` and `aladdinConnect()` in tests/fake-ha.js follow Home
  Assistant's smartthings and aladdin_connect code (December 2026). Its docs page says sign-in needs a Home Assistant
  Link subscription, but the code signs in through Nabu Casa's account linking, which Home Assistant's YoLink and Volvo
  pages call free. The card says nothing about cost until an official page settles it.
- Home Assistant's own commands: registry fields (2026.11 added `next_name_part` and alias `null` = the computed name).

## Tests
`node tests/unit.test.js`, `python3 tests/e2e.py` and `python3 tests/save-e2e.py` (Playwright, Chrome at
`/usr/bin/google-chrome` or `CHROME`; `SHOTS=folder` saves screenshots, `images/card.png` is `readme.png` from there).
Run all three before pushing.
`python3 tools/record-demo.py` records the demo on the test page: `images/demo.gif` for the README and an MP4 for posts.

## Commits
Author commits as `LifeboatLabs <361480394+LifeboatLabs@users.noreply.github.com>`.
