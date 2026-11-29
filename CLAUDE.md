# Done With SmartThings: notes for Claude

A free Home Assistant dashboard card that moves SmartThings devices to Home Assistant's own Zigbee (ZHA, Zigbee2MQTT),
Z-Wave JS and Matter,
and Samsung appliances to LocalThings (a community integration), keeping names, rooms, entity IDs, history and automations. SmartThings stops working in Home
Assistant after 15 December 2026 without its paid Developer Plan. Installed from the Marketplace (formerly HACS) as a
Dashboard repository. Part of Lifeboat Labs (https://lifeboatlabs.github.io).

## Files
- `done-with-smartthings.js`: everything, one file. `core` (no browser APIs, so `tests/unit.test.js` runs it in Node):
  the snapshot, sorting devices into kinds, finding the new device, pairing entities, `planMove` (works out every change
  before anything changes), `run` and undo, saving. Then the card (`done-with-smartthings-card`), only in the browser.
- `tests/fake-ha.js`: a pretend Home Assistant written from Home Assistant's own code (config/entity_registry.py,
  recorder/entity_registry.py, search, smartthings/__init__.py). Keep it faithful: if Home Assistant behaves differently,
  change the fake first, then the card. `scenario()` is a home with one SmartThings device of every kind.
- `tests/harness.html`, `harness.js`, `harness.css`: the card on a page with the fake, Home Assistant's theme colours.
- `hacs.json`: `filename` must stay `done-with-smartthings.js`.

## Rules
- No build step, no dependencies, plain browser JavaScript.
- It only talks to the user's own Home Assistant (`hass.callWS`, `hass.callApi`). Never fetch anything else (a test checks).
- Read only until the person selects "Move it". Every change has an undo, except removing SmartThings leftovers.
- Remove old SmartThings entities, never rename them: removing keeps history under the entity ID.
- Never touch a device SmartThings still provides (it would come back as a copy): the plan blocks it.
- Samsung appliances must stay in the SmartThings app (removing one resets its Wi-Fi), so they only move once SmartThings
  stops providing them in Home Assistant. Never tell people to remove an appliance from SmartThings.
- Write for non-technical people: plain words, say what to do next. No jargon in the card (a test checks some words).
- Every fact comes from an official source, linked in `core.LINKS` and the README. Update "Checked on" in the README.
- When the version changes, change it in the file's first comment, `core.VERSION` and the README (a test checks).

## Facts that will change (re-check these)
- SmartThings' notice (`core.LINKS.notice`): dates, the Developer Plan.
- Home Assistant's Marketplace (2026.11): how custom repositories are added, whether releases are needed.
- LocalThings (`core.LINKS.localthings`): which appliances it runs, whether its device ID is the SmartThings one, and
  its advice to keep appliances in SmartThings. `localThings()` in tests/fake-ha.js follows its 0.40 code.
- Home Assistant's own commands: registry fields (2026.11 added `next_name_part` and alias `null` = the computed name).

## Tests
`node tests/unit.test.js` and `python3 tests/e2e.py` (Playwright, Chrome at `/usr/bin/google-chrome` or `CHROME`;
`SHOTS=folder` saves screenshots, `images/card.png` is `readme.png` from there). Run both before pushing.
`python3 tools/record-demo.py` records the demo on the test page: `images/demo.gif` for the README and an MP4 for posts.

## Commits
Author commits as `LifeboatLabs <361480394+LifeboatLabs@users.noreply.github.com>`.
