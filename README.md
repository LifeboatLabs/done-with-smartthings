# Done With SmartThings

After 15 December 2026, SmartThings only works in Home Assistant with its paid Developer Plan, and that date applies
even where the plan isn't sold ([what SmartThings said](https://community.smartthings.com/t/changes-to-the-smartthings-integration-for-home-assistant-what-s-happening-and-what-you-need-to-do/311942)).

**Done With SmartThings** is a free Home Assistant card that helps you move your devices to Home Assistant's own Zigbee,
Z-Wave and Matter (Samsung appliances to [LocalThings](https://github.com/mbillow/localthings), and devices from other
brands, like Aladdin Connect garage doors, to their maker's own integration), and keeps their
**names, rooms, entity IDs, history and automations**.

**Not on Home Assistant yet?** [Save your SmartThings setup](https://lifeboatlabs.github.io/done-with-smartthings/)
keeps a record of every device, room, scene and routine in your SmartThings account, and how each device connects, as a
spreadsheet and a file. It uses a SmartThings token, so it only works until 15 December.

[![Open in Home Assistant](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=LifeboatLabs&repository=done-with-smartthings&category=plugin)

<img src="images/demo.gif" alt="A 30-second demo: take a snapshot, a motion sensor moved to Zigbee is spotted by its address, the card shows every change, then moves it and keeps its entity IDs" width="432">

*Recorded on the test page with pretend devices (`tools/record-demo.py`).*

**This is a beta (version 0.3.0).** It's tested against a pretend Home Assistant built from Home Assistant's own code,
not yet on many real homes. Make a backup first, and please [tell us how it goes](https://github.com/LifeboatLabs/done-with-smartthings/issues).

## What it does

1. **Takes a snapshot** of everything SmartThings put into Home Assistant: devices, entities, names, rooms, labels, and
   the automations, scripts and scenes that use them. It also asks SmartThings how each device connects (Zigbee, Z-Wave,
   Matter, a brand's cloud), which only works while SmartThings still does. Nothing in Home Assistant changes.
2. **Finds each device again** once you've moved it: by its Zigbee address on ZHA or Zigbee2MQTT, by its serial number
   on Matter, by its network address for Samsung TVs, by its device ID for Samsung appliances on LocalThings when that's
   the same as SmartThings', and on Home Assistant's own [Aladdin Connect](https://www.home-assistant.io/integrations/aladdin_connect/)
   integration for Aladdin Connect garage doors (by name, or when there's only one). If it can't tell, you pick the device
   from a list.
3. **Moves it over**, after showing you every change:
   - the new entities take over the old entity IDs, so dashboards, automations, scripts, the energy dashboard and history carry on
   - the device gets its old name, room and labels
   - entity names, icons, labels and aliases come across, and so does whether each one is shared with Assist, Alexa or Google Assistant
   - automations and scripts that point at the device itself (device triggers, conditions and actions) are pointed at the new one
4. **Undoes it** if you change your mind.

You still move each device yourself: remove it in the SmartThings app, then add it in Home Assistant. The card does
everything around that: the renaming, the rooms and the automations. Samsung appliances are different: keep them in the
SmartThings app (see below).

## What it can't do

- **Samsung appliances can't move until SmartThings stops working in Home Assistant** after 15 December. Removing an
  appliance from the SmartThings app resets its Wi-Fi, so it has to stay there, and SmartThings keeps it in Home
  Assistant until the free connection ends. Add it to [LocalThings](https://github.com/mbillow/localthings) now: it's a
  free integration in the Marketplace that runs most Samsung appliances from about 2022 on, and some older ones, over
  your home network with no Samsung account. Both work side by side until the 15th, then the card moves the name, room
  and entity IDs across. To move appliances sooner, move everything else first, then delete the SmartThings integration
  in Home Assistant (that doesn't remove your appliances from SmartThings). Appliances LocalThings can't add yet need
  the Developer Plan.
- **Zigbee and Z-Wave need an adapter** plugged into Home Assistant (with ZHA, Zigbee2MQTT or Z-Wave JS set up).
- **Entities with no match aren't moved.** Buttons often work differently on their new integration, so the card lists the
  automations to check.
- **Automations written in YAML** can't be changed by the card. It tells you which ones use the device.
- **SmartThings scenes** run in Samsung's cloud. The card lists them so you can make them again.

## Install

**Home Assistant 2026.11 or later**, with the Marketplace:

1. Go to **Settings** > **Marketplace** and select **Add from link**.
2. Under **GitHub link**, enter `LifeboatLabs/done-with-smartthings` and select **Add**. The first time, Home Assistant asks
   you to connect GitHub. If it asks for a type, choose **Dashboard**.
3. Install it, then reload your browser.

**Older Home Assistant with HACS:** in HACS, open the menu (three dots) > **Custom repositories**, add
`https://github.com/LifeboatLabs/done-with-smartthings` with the type **Dashboard**, then download it and reload your browser.

**Then add the card:** go to **Settings** > **Dashboards** > **Add dashboard** > **New dashboard from scratch** and call it
"Moving". Open it, select the pencil to edit, select **Add card** and search for **Done With SmartThings**.
In YAML it's `type: custom:done-with-smartthings-card`.

You need to be an administrator. Moving devices needs Home Assistant 2026.8 or later (that's when Home Assistant
started keeping each integration's devices separate, which the card relies on). The snapshot works on older versions,
so you can take it now and update later.

## Is it safe?

- It only reads until you select **Move it** on a device, and it shows every change first.
- It only talks to your own Home Assistant, through the same connection the dashboard uses. There are no servers and
  no tracking. (The browser test checks it fetches nothing else.)
- The snapshot is kept in your Home Assistant user profile, so it's in your backups too, and you can download a copy.
- Every move can be undone. The one thing undo can't bring back is a SmartThings entity the card removed to free its
  name, and it only removes ones SmartThings has stopped providing.

## Questions

**Do I keep my history?**
Yes. Home Assistant keeps history and long-term statistics under the entity ID, and the new entity takes over that ID,
so its graphs carry on from the old ones. Your log will show a line like *Cannot migrate history for entity_id ...
because the new entity_id is already in use*. That's expected: it means the old history stayed where it was. If the new
device reports in a different kind of unit, the card warns you before the move.

**Do I have to remove the device from SmartThings first?**
Yes. A Zigbee or Z-Wave device can only be on one network. A Matter device can be on both, so share it to Home Assistant
first, then remove it from SmartThings. The card waits until SmartThings has let go of it, so SmartThings doesn't add it
back as a copy. Samsung appliances are the exception: keep them in the SmartThings app, because removing one resets its
Wi-Fi (LocalThings explains this).

**My device is from another brand, like an Aladdin Connect garage door.**
It reaches SmartThings through its maker's own cloud, so it's under **Devices from other brands**. Add the maker's own
Home Assistant integration, remove the device from SmartThings, then pick it in the card. For Aladdin Connect garage
doors, the card names the integration to add and spots the door by itself. LocalThings is only for Samsung appliances.

**I've already removed some devices from SmartThings. Can it still help?**
Only with the ones still there when you take the snapshot. When you remove a device from SmartThings, Home Assistant
deletes it too. So take the snapshot first.

**It's after 15 December and I didn't take a snapshot.**
Don't delete the SmartThings integration yet. Home Assistant keeps its devices and entities after it stops working, so
the card can still take a snapshot. It just can't ask SmartThings how each device connects, so you'll pick more of them
yourself.

**I'm paying for the Developer Plan.**
Then you don't need this, unless you want your devices to work without the cloud.

**Was it made with AI?**
Yes. Lifeboat Labs built it with help from Claude, an AI made by Anthropic. It's checked by unit tests and a browser
test, run against a pretend Home Assistant written from Home Assistant's own source code (`tests/`).

## How it works

One JavaScript file, no build step, no dependencies: `done-with-smartthings.js`. It uses Home Assistant's own commands,
the same ones its settings pages use:

- reading: `config/device_registry/list`, `config/entity_registry/list` and `get_entries`, `config_entries/get`,
  `search/related`, the automation, script and scene config, and the SmartThings config entry's diagnostics
- the snapshot and the record of moves: `frontend/set_user_data` (your user profile)
- moving: `config/entity_registry/remove` for SmartThings leftovers, `config/entity_registry/update` with `new_entity_id`,
  `config/device_registry/update`, `homeassistant/expose_entity`, and saving automation and script configs with the
  old device and entity registry ids replaced

The order matters for history: the old SmartThings entity is removed (not renamed), so its history stays under the
entity ID, and the recorder won't move the new entity's few minutes of history onto a name that already has some.

**The save page** (`docs/`, on GitHub Pages) reads `GET /v1/locations`, `/v1/locations/{id}/rooms`, every page of
`/v1/devices`, `/v1/scenes` and `/v1/rules` from SmartThings with a token the person makes, and saves a spreadsheet and the
full answers (minus the home's map position). Its Content Security Policy allows connections to `api.smartthings.com`
only, and it never keeps the token. If the browser can't reach SmartThings, it gives the same requests as PowerShell
(Windows) and Terminal (Mac) commands that save `smartthings-setup.json` for the page to open.

Tests: `node tests/unit.test.js` (no dependencies; it also runs the Mac commands against a pretend SmartThings),
`python3 tests/e2e.py` and `python3 tests/save-e2e.py` (Playwright and Chrome).

## Sources

Checked on 29 November 2026 (Aladdin Connect on 12 December 2026).

- SmartThings: [Changes to the SmartThings integration for Home Assistant](https://community.smartthings.com/t/changes-to-the-smartthings-integration-for-home-assistant-what-s-happening-and-what-you-need-to-do/311942)
- Home Assistant: [2026.11 release notes](https://www.home-assistant.io/blog/2026/11/04/release-202611/) and the [Marketplace](https://www.home-assistant.io/integrations/marketplace/)
- Moving devices: [ZHA](https://www.home-assistant.io/integrations/zha/), [Zigbee2MQTT](https://www.zigbee2mqtt.io/guide/usage/pairing_devices.html),
  [Z-Wave JS](https://www.home-assistant.io/integrations/zwave_js/), [Matter](https://www.home-assistant.io/integrations/matter/),
  [Samsung Smart TV](https://www.home-assistant.io/integrations/samsungtv/)
- SmartThings' API plans: [A new enhanced SmartThings API experience](https://blog.smartthings.com/smartthings-updates/a-new-enhanced-smartthings-api-experience/)
- Samsung appliances: [LocalThings](https://github.com/mbillow/localthings) (which appliances it runs, keeping them in
  SmartThings, and its device ID being the SmartThings one on at least some appliances)
- Aladdin Connect garage doors: Home Assistant's [Aladdin Connect integration](https://www.home-assistant.io/integrations/aladdin_connect/),
  and Home Assistant's own code for how it makes a door ([`aladdin_connect/entity.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/aladdin_connect/entity.py),
  [`cover.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/aladdin_connect/cover.py)) and how
  SmartThings does ([`smartthings/cover.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/smartthings/cover.py))

---

Part of [Lifeboat Labs](https://lifeboatlabs.github.io): free, open-source tools for when something you rely on shuts down.
Not made by, or connected with, Samsung, SmartThings, Home Assistant or the Open Home Foundation. MIT licence.
