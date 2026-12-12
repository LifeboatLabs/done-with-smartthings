/*
 * Done With SmartThings 0.3.0
 * A Home Assistant dashboard card that moves SmartThings devices to Home Assistant's own
 * Zigbee, Z-Wave and Matter, Samsung appliances to LocalThings, and Aladdin Connect garage
 * doors to Home Assistant's own Aladdin Connect integration, and keeps their names,
 * rooms, entity IDs, history and automations.
 *
 * https://github.com/LifeboatLabs/done-with-smartthings
 * MIT licence. Made by Lifeboat Labs with help from Claude (an AI by Anthropic).
 * Not made by, or connected with, Samsung, SmartThings or Home Assistant.
 *
 * It only talks to your own Home Assistant, through the same connection the dashboard uses.
 */
(function () {
  'use strict';

  const core = {};
  core.VERSION = '0.3.0';
  core.DOMAIN = 'smartthings';
  core.CUTOFF = [2026, 12, 15]; // the old SmartThings connection stops working after this day
  core.STORE_KEY = 'done_with_smartthings';
  core.REPO = 'https://github.com/LifeboatLabs/done-with-smartthings';
  core.ASSISTANTS = ['conversation', 'cloud.alexa', 'cloud.google_assistant'];
  core.MAX_SAVE = 3 * 1024 * 1024; // Home Assistant's connection takes messages up to 4 MB
  // From 2026.8 each device belongs to one integration, so a device moved to ZHA is a new device
  // rather than being merged into the SmartThings one. Moving relies on that; the snapshot doesn't.
  core.MIN_HA = [2026, 8];

  core.LINKS = {
    notice: 'https://community.smartthings.com/t/changes-to-the-smartthings-integration-for-home-assistant-what-s-happening-and-what-you-need-to-do/311942',
    zha: 'https://www.home-assistant.io/integrations/zha/',
    z2m: 'https://www.zigbee2mqtt.io/guide/usage/pairing_devices.html',
    zwave: 'https://www.home-assistant.io/integrations/zwave_js/',
    matter: 'https://www.home-assistant.io/integrations/matter/',
    samsungtv: 'https://www.home-assistant.io/integrations/samsungtv/',
    localthings: 'https://github.com/mbillow/localthings',
    aladdin: 'https://www.home-assistant.io/integrations/aladdin_connect/',
    integrations: 'https://www.home-assistant.io/integrations/',
    companion: 'https://companion.home-assistant.io/',
    toggle: 'https://www.home-assistant.io/integrations/input_boolean/',
    scene: 'https://www.home-assistant.io/integrations/scene/',
    issues: 'https://github.com/LifeboatLabs/done-with-smartthings/issues',
  };

  // What each kind of device is, and how it moves. Plain words: this is what people read.
  core.KINDS = [
    {
      id: 'zigbee', title: 'Zigbee devices', moves: true,
      how: [
        'You need a Zigbee adapter plugged into Home Assistant, with ZHA or Zigbee2MQTT set up.',
        'In the SmartThings app, remove the device.',
        'Reset the device (its manual says how), then add it in Home Assistant.',
        'Come back here. The card spots it by its Zigbee address.',
      ],
      links: [['How to add a device with ZHA', 'zha'], ['How to add a device with Zigbee2MQTT', 'z2m']],
    },
    {
      id: 'zwave', title: 'Z-Wave devices', moves: true,
      how: [
        'You need a Z-Wave adapter plugged into Home Assistant, with Z-Wave JS set up.',
        'In the SmartThings app, remove the device.',
        'Add it in Home Assistant with Z-Wave JS.',
        'Come back here and check the card picked the right one.',
      ],
      links: [['How to add a device with Z-Wave JS', 'zwave']],
    },
    {
      id: 'matter', title: 'Matter devices', moves: true,
      how: [
        'In the SmartThings app, open the device and look for the option to share it with another app. It gives you a pairing code.',
        'In Home Assistant, add a Matter device and use that code.',
        'When it works in Home Assistant, remove it from SmartThings.',
        'Come back here. The card spots it by its serial number.',
      ],
      links: [['How to add a device with Matter', 'matter']],
    },
    {
      id: 'tv', title: 'Samsung TVs', moves: true,
      how: [
        'Home Assistant’s own Samsung Smart TV integration talks to the TV over your home network.',
        'Add it in Home Assistant, then remove the TV from SmartThings.',
        'Come back here and move it.',
      ],
      links: [['About the Samsung Smart TV integration', 'samsungtv']],
    },
    {
      id: 'cloud', title: 'Devices from other brands', moves: true,
      how: [
        'These reach SmartThings through their maker’s own cloud. Many makers have their own Home Assistant integration.',
        'Add that integration, then remove the device from SmartThings.',
        'Come back here and pick the device.',
      ],
      links: [['Find an integration', 'integrations']],
    },
    {
      id: 'lan', title: 'Devices on your home network', moves: true,
      how: [
        'These talk to your SmartThings hub over your home network. Look for their maker’s own integration in Home Assistant.',
        'Add it, remove the device from SmartThings, then come back here and pick it.',
      ],
      links: [['Find an integration', 'integrations']],
    },
    {
      id: 'unknown', title: 'Devices the card can’t place', moves: true,
      how: [
        'The card couldn’t tell how these connect. Z-Wave devices often look like this.',
        'Move each one the usual way for its kind, then come back here and pick it.',
      ],
      links: [['How to add a device with Z-Wave JS', 'zwave'], ['Find an integration', 'integrations']],
    },
    {
      // LocalThings (github.com/mbillow/localthings) talks to the appliance on the home network.
      // Its device ID is the appliance's own ID, which on at least some appliances is also the
      // SmartThings device ID (its README says so), so the card can sometimes find it by itself.
      id: 'appliance', title: 'Samsung appliances', moves: true,
      how: [
        'LocalThings, a free integration in the Marketplace (HACS), runs most Samsung appliances from about 2022 on, and some older ones, over your home network with no Samsung account. Install it, then add each appliance with its IP address (your router’s list of devices shows it).',
        'Keep the appliance in the SmartThings app. Removing it there resets its Wi-Fi.',
        'Come back here. The card spots it by its device ID when it can. If it doesn’t, pick it.',
        'You can move it once the free SmartThings connection ends after 15 December. Until then, both work side by side.',
        'Appliances LocalThings can’t add yet need SmartThings’ Developer Plan to stay in Home Assistant.',
      ],
      links: [['About LocalThings', 'localthings'], ['What SmartThings said', 'notice']],
    },
    {
      id: 'hub', title: 'Your SmartThings hub', moves: false,
      how: ['Nothing to move. Once its devices are moved, you can retire it.'],
      links: [],
    },
    {
      id: 'phone', title: 'Phones', moves: false,
      how: ['SmartThings used these to tell if you were home. The Home Assistant Companion app does this instead.'],
      links: [['About the Companion app', 'companion']],
    },
    {
      id: 'virtual', title: 'Virtual switches', moves: false,
      how: ['These only existed in SmartThings. Make a Toggle helper in Home Assistant instead.'],
      links: [['About Toggle helpers', 'toggle']],
    },
  ];
  core.kind = (id) => core.KINDS.find((k) => k.id === id) || core.KINDS.find((k) => k.id === 'unknown');

  // Makers whose devices reach SmartThings through their own cloud, and the Home Assistant
  // integration that talks to that cloud itself. The card names the integration, and looks there
  // for the device. `test` reads the maker and model SmartThings gave Home Assistant (from the
  // device's details in SmartThings' own records: smartthings/__init__.py) and the maker in
  // SmartThings' diagnostics.
  core.BRANDS = [
    {
      // Genie's Aladdin Connect garage doors. Home Assistant's own integration makes one device per
      // door, named after the door in the Aladdin Connect app (aladdin_connect/entity.py). Which
      // maker name SmartThings shows isn't documented, so either word will do.
      id: 'aladdin', domain: 'aladdin_connect', test: /aladdin|genie/i,
      how: 'This looks like a Genie Aladdin Connect garage door. Home Assistant has its own Aladdin Connect integration: add it and sign in with your Aladdin Connect account. The card spots the door by itself once it’s there.',
      link: ['About Home Assistant’s Aladdin Connect integration', 'aladdin'],
    },
  ];
  core.BRAND_KINDS = ['cloud', 'lan', 'unknown']; // the kinds whose next step is "find its maker's integration"
  core.brandOf = function (device) {
    if (!device || !core.BRAND_KINDS.includes(device.kind)) return null;
    const said = [device.manufacturer, device.model, device.diag && device.diag.brand].filter(Boolean).join(' ');
    return core.BRANDS.find((b) => b.test.test(said)) || null;
  };

  core.HOW_FOUND = {
    zigbee: 'Same Zigbee address',
    serial: 'Same serial number',
    mac: 'Same network address',
    zwave: 'Same Z-Wave model',
    id: 'Same device ID',
    maker: 'From its maker’s own integration',
    picked: 'You picked it',
  };

  // ---------- small helpers ----------

  const uniq = (list) => [...new Set(list)];
  const clone = (value) => (value == null ? value : JSON.parse(JSON.stringify(value)));
  const num = (v) => (v == null || v === '' || isNaN(Number(v)) ? null : Number(v));
  core.domainOf = (entityId) => String(entityId).split('.')[0];
  core.clone = clone;

  core.daysLeft = function (now) {
    const [y, m, d] = core.CUTOFF;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((new Date(y, m - 1, d) - today) / 86400000);
  };

  core.normZigbee = function (value) {
    const hex = String(value || '').toLowerCase().replace(/^0x/, '').replace(/[^0-9a-f]/g, '');
    return hex.length === 16 ? hex.match(/../g).join(':') : null;
  };
  core.normMac = function (value) {
    const hex = String(value || '').toLowerCase().replace(/[^0-9a-f]/g, '');
    return hex.length === 12 ? hex.match(/../g).join(':') : null;
  };
  core.stIdOf = function (device) {
    for (const pair of device.identifiers || []) if (pair[0] === core.DOMAIN) return String(pair[1]);
    return null;
  };
  core.zigbeeOf = function (device) {
    for (const pair of device.connections || []) if (pair[0] === 'zigbee') return core.normZigbee(pair[1]);
    return null;
  };
  core.macsOf = function (device) {
    const out = [];
    for (const pair of device.connections || []) if (pair[0] === 'mac' && core.normMac(pair[1])) out.push(core.normMac(pair[1]));
    return out;
  };
  core.deviceName = (device) => (device && (device.name_by_user || device.name)) || 'Unnamed device';
  core.entriesOf = (device) => (device.config_entry_id ? [device.config_entry_id] : device.config_entries || []);

  // Home Assistant versions look like 2026.11.3, 2026.12.0b1 or 2026.12.0.dev20261120.
  core.haVersion = function (version) {
    const m = /^(\d{4})\.(\d{1,2})/.exec(String(version || ''));
    return m ? Number(m[1]) * 100 + Number(m[2]) : null;
  };
  core.haTooOld = function (version) {
    const v = core.haVersion(version);
    return v != null && v < core.MIN_HA[0] * 100 + core.MIN_HA[1]; // can't tell: don't stand in the way
  };

  // From 2026.11, an entity name you set no longer starts with the device's name: Home Assistant
  // adds that itself. Its update took the device name off the front of names, and put the entity's
  // own name first in its voice aliases (as null). A snapshot from before then gets the same.
  core.NAMES_2026_11 = 202611;
  core.stripPrefix = function (name, prefix) {
    if (!name || !prefix) return null;
    if (name.slice(0, prefix.length).toLowerCase() !== prefix.toLowerCase()) return null;
    const rest = name.slice(prefix.length).replace(/^[ \-:]+/, '');
    if (!rest) return '';
    if (rest.length === name.length - prefix.length) return null; // no space or dash after it
    const first = rest.split(' ')[0];
    return first !== first.toLowerCase() ? rest : rest[0].toUpperCase() + rest.slice(1);
  };
  core.namesFor = function (o, head, fromVersion, toVersion) {
    let name = o.name;
    let aliases = o.aliases || [];
    const from = core.haVersion(fromVersion);
    const to = core.haVersion(toVersion);
    if (from != null && to != null && from < core.NAMES_2026_11 && to >= core.NAMES_2026_11) {
      if (name && !o.area_id) {
        const stripped = core.stripPrefix(name, head.name_by_user || head.name);
        if (stripped !== null) name = stripped;
      }
      if (aliases.length && !aliases.includes(null)) aliases = [null, ...aliases];
    }
    return { name, aliases };
  };

  core.errorText = function (err) {
    if (!err) return 'Something went wrong.';
    if (typeof err === 'string') return err;
    if (err.body && err.body.message) return err.body.message;
    if (err.message) return err.message;
    if (err.code) return String(err.code);
    return 'Something went wrong.';
  };

  // ---------- SmartThings diagnostics ----------
  // Home Assistant can download what SmartThings knows about each device (only while the
  // integration still works). The card keeps the few fields that say how a device connects.

  core.readDiagnostics = function (json) {
    const data = json && typeof json === 'object' ? (json.data || json) : null;
    let items = data && data.devices;
    if (items && !Array.isArray(items)) items = items.items;
    const out = {};
    for (const d of Array.isArray(items) ? items : []) {
      if (!d || typeof d.deviceId !== 'string') continue;
      out[d.deviceId] = core.slimDiag(d);
    }
    return out;
  };

  core.slimDiag = function (d) {
    const z = d.zwave || null;
    return {
      type: typeof d.type === 'string' ? d.type.toUpperCase() : null,
      eui: d.zigbee && d.zigbee.eui ? core.normZigbee(d.zigbee.eui) : null,
      zwave: z ? { mfr: num(z.manufacturerId), type: num(z.productType), id: num(z.productId) } : null,
      ocf: d.ocf && d.ocf.ocfDeviceType ? String(d.ocf.ocfDeviceType) : null,
      brand: (d.viper && d.viper.manufacturerName) || (d.ocf && d.ocf.manufacturerName) || d.deviceManufacturerCode || null,
      parent: typeof d.parentDeviceId === 'string' ? d.parentDeviceId : null,
    };
  };

  // ---------- what kind of device is it? ----------

  core.classify = function (device, diag, entities) {
    const type = diag && diag.type;
    if (type === 'ZIGBEE') return 'zigbee';
    if (type === 'ZWAVE') return 'zwave';
    if (type === 'MATTER') return 'matter';
    if (type === 'HUB') return 'hub';
    if (type === 'MOBILE') return 'phone';
    if (type === 'VIRTUAL') return 'virtual';
    if (type === 'VIPER' || type === 'ENDPOINT_APP') return 'cloud';
    if (type === 'LAN') return 'lan';
    if (type === 'OCF' || type === 'IR_OCF') return diag.ocf === 'oic.d.tv' ? 'tv' : 'appliance';
    if (diag && diag.eui) return 'zigbee';
    // Without diagnostics, go by what SmartThings put in Home Assistant's device list.
    const conns = device.connections || [];
    const zigbee = conns.some((c) => c[0] === 'zigbee');
    if (zigbee && (conns.some((c) => c[0] === 'mac') || /hub/i.test(device.model || ''))) return 'hub';
    if (zigbee) return 'zigbee';
    const tv = (entities || []).some((e) => core.domainOf(e.entity_id) === 'media_player');
    if (device.manufacturer && device.model_id) return tv ? 'tv' : 'appliance';
    if (device.serial_number && !device.manufacturer) return 'matter';
    if (device.manufacturer && device.model) return 'cloud';
    return 'unknown';
  };

  // ---------- the snapshot ----------
  // Everything SmartThings put into Home Assistant, saved before it goes: devices, entities,
  // names, rooms, labels, and the automations, scripts and scenes that use them.

  core.slimDevice = (d) => ({
    id: d.id, name: d.name || null, name_by_user: d.name_by_user || null,
    area_id: d.area_id || null, labels: d.labels || [], manufacturer: d.manufacturer || null,
    model: d.model || null, model_id: d.model_id || null, serial_number: d.serial_number || null,
    hw_version: d.hw_version || null, sw_version: d.sw_version || null,
    via_device_id: d.via_device_id || d.parent_device_id || null, disabled_by: d.disabled_by || null,
    identifiers: d.identifiers || [], connections: d.connections || [],
    config_entries: core.entriesOf(d), created_at: d.created_at || null,
  });

  core.entityInfo = function (e, ext, state) {
    const attrs = (state && state.attributes) || {};
    const caps = (ext && ext.capabilities) || {};
    const x = ext || {};
    return {
      id: e.id, entity_id: e.entity_id, domain: core.domainOf(e.entity_id), unique_id: e.unique_id || null,
      device_id: e.device_id || null, platform: e.platform || null, config_entry_id: e.config_entry_id || null,
      name: e.name != null ? e.name : null, icon: e.icon != null ? e.icon : null,
      area_id: e.area_id || null, labels: e.labels || [], aliases: x.aliases || [],
      disabled_by: e.disabled_by || null, hidden_by: e.hidden_by || null,
      entity_category: e.entity_category || null, original_name: e.original_name != null ? e.original_name : null,
      translation_key: e.translation_key || null,
      device_class: x.device_class || x.original_device_class || attrs.device_class || null,
      unit: attrs.unit_of_measurement || null,
      state_class: attrs.state_class || caps.state_class || null,
      options: e.options || {},
      friendly_name: attrs.friendly_name || null,
      state: state ? state.state : null,
    };
  };

  core.readLive = async function (api) {
    const [devices, entities, entries] = await Promise.all([
      api.ws({ type: 'config/device_registry/list' }),
      api.ws({ type: 'config/entity_registry/list' }),
      api.ws({ type: 'config_entries/get' }),
    ]);
    return { devices, entities, entries, states: api.states() || {} };
  };

  core.stEntryIds = (live) => new Set(live.entries.filter((e) => e.domain === core.DOMAIN).map((e) => e.entry_id));

  core.isStDevice = function (device, stEntries) {
    return Boolean(core.stIdOf(device)) || core.entriesOf(device).some((id) => stEntries.has(id));
  };

  // A device and its child devices (Home Assistant 2026.9 splits some multi-part devices that way).
  core.familyIds = (live, deviceId) => [deviceId, ...live.devices.filter((d) => d.parent_device_id === deviceId).map((d) => d.id)];

  core.extended = async function (api, entityIds) {
    if (!entityIds.length) return {};
    try {
      return (await api.ws({ type: 'config/entity_registry/get_entries', entity_ids: entityIds })) || {};
    } catch (err) {
      return {};
    }
  };

  core.configPath = (ref) => `config/${ref.kind}/config/${encodeURIComponent(ref.id)}`;

  // Which automations, scripts and scenes use these devices (Home Assistant's own search).
  core.findRefs = async function (api, live, deviceIds) {
    const refs = {};
    for (const id of deviceIds) {
      let related = {};
      try {
        related = (await api.ws({ type: 'search/related', item_type: 'device', item_id: id })) || {};
      } catch (err) {
        related = {};
      }
      for (const kind of ['automation', 'script', 'scene']) {
        for (const entityId of related[kind] || []) {
          refs[entityId] = refs[entityId] || { kind, entity_id: entityId, devices: [] };
          if (!refs[entityId].devices.includes(id)) refs[entityId].devices.push(id);
        }
      }
    }
    for (const ref of Object.values(refs)) {
      const state = live.states[ref.entity_id];
      const attrs = (state && state.attributes) || {};
      ref.name = attrs.friendly_name || ref.entity_id;
      if (ref.kind === 'script') {
        const reg = live.entities.find((e) => e.entity_id === ref.entity_id);
        ref.id = (reg && reg.unique_id) || ref.entity_id.slice('script.'.length);
      } else {
        ref.id = attrs.id != null ? String(attrs.id) : null;
      }
    }
    return refs;
  };

  core.loadConfigs = async function (api, refs) {
    const out = [];
    for (const ref of Object.values(refs)) {
      const item = { kind: ref.kind, entity_id: ref.entity_id, name: ref.name, id: ref.id, devices: ref.devices || [], config: null };
      if (ref.id) {
        try {
          item.config = await api.rest('GET', core.configPath(ref));
        } catch (err) {
          item.config = null; // written in YAML, so it can't be changed from here
        }
      }
      if (!item.config && (ref.kind === 'automation' || ref.kind === 'script')) {
        try {
          const r = await api.ws({ type: `${ref.kind}/config`, entity_id: ref.entity_id });
          item.yaml = (r && r.config) || null; // can be read, not changed
        } catch (err) {
          item.yaml = null;
        }
      }
      out.push(item);
    }
    return out;
  };

  core.takeSnapshot = async function (api, now, haVersion) {
    const live = await core.readLive(api);
    const stEntries = core.stEntryIds(live);
    const devices = live.devices.filter((d) => core.isStDevice(d, stEntries));
    const deviceIds = new Set(devices.map((d) => d.id));
    const regEntities = live.entities.filter((e) => e.platform === core.DOMAIN || deviceIds.has(e.device_id));
    const ext = await core.extended(api, regEntities.map((e) => e.entity_id));

    const diag = {};
    let diagnostics = 'none';
    for (const entry of live.entries.filter((e) => e.domain === core.DOMAIN)) {
      if (entry.state !== 'loaded') { if (diagnostics === 'none') diagnostics = 'unavailable'; continue; }
      try {
        Object.assign(diag, core.readDiagnostics(await api.rest('GET', `diagnostics/config_entry/${entry.entry_id}`)));
        diagnostics = 'saved';
      } catch (err) {
        if (diagnostics === 'none') diagnostics = 'unavailable';
      }
    }

    const [areas, labels] = await Promise.all([
      api.ws({ type: 'config/area_registry/list' }).catch(() => []),
      api.ws({ type: 'config/label_registry/list' }).catch(() => []),
    ]);

    const entities = regEntities.map((e) => core.entityInfo(e, ext[e.entity_id], live.states[e.entity_id]));
    const snapDevices = devices.map((d) => {
      const slim = core.slimDevice(d);
      slim.diag = diag[(core.stIdOf(d) || '').split('_')[0]] || null;
      slim.kind = core.classify(slim, slim.diag, entities.filter((e) => e.device_id === d.id));
      return slim;
    });
    const refs = await core.findRefs(api, live, [...deviceIds]);
    const configs = await core.loadConfigs(api, refs);

    return {
      format: 1, app: core.VERSION, ha: haVersion || null,
      taken: now.toISOString(), first: now.toISOString(), diagnostics,
      entries: live.entries.filter((e) => e.domain === core.DOMAIN).map((e) => ({ entry_id: e.entry_id, title: e.title, state: e.state })),
      devices: snapDevices, entities, configs,
      areas: Object.fromEntries((areas || []).map((a) => [a.area_id, a.name])),
      labels: Object.fromEntries((labels || []).map((l) => [l.label_id, l.name])),
    };
  };

  // A new snapshot keeps what the old one knew about devices that have gone since:
  // those are the ones being moved.
  core.mergeSnapshot = function (older, fresh) {
    if (!older) return fresh;
    const oldDevices = new Map(older.devices.map((d) => [d.id, d]));
    const devices = fresh.devices.map((d) => {
      const before = oldDevices.get(d.id);
      if (before && !d.diag && before.diag) return { ...d, diag: before.diag, kind: before.kind };
      return d;
    });
    const freshIds = new Set(devices.map((d) => d.id));
    for (const d of older.devices) if (!freshIds.has(d.id)) devices.push(d);
    const entityIds = new Set(fresh.entities.map((e) => e.id));
    const entities = fresh.entities.concat(older.entities.filter((e) => !entityIds.has(e.id)));
    const configKeys = new Set(fresh.configs.map((c) => c.entity_id));
    const configs = fresh.configs.concat((older.configs || []).filter((c) => !configKeys.has(c.entity_id)));
    return {
      ...fresh, devices, entities, configs,
      first: older.first || older.taken,
      diagnostics: fresh.diagnostics === 'saved' ? 'saved' : older.diagnostics,
      areas: { ...older.areas, ...fresh.areas }, labels: { ...older.labels, ...fresh.labels },
    };
  };

  // ---------- the list of devices ----------

  // A SmartThings device and the parts that hang off it (SmartThings sometimes makes a separate
  // device for each switch on a multi-switch). They move together.
  core.groups = function (snapshot) {
    const byId = new Map(snapshot.devices.map((d) => [d.id, d]));
    const parentOf = (d) => {
      const p = d.via_device_id && byId.get(d.via_device_id);
      return p && p.kind !== 'hub' ? p : null;
    };
    const top = (d) => { let cur = d; const seen = new Set(); while (parentOf(cur) && !seen.has(cur.id)) { seen.add(cur.id); cur = parentOf(cur); } return cur; };
    const groups = new Map();
    for (const d of snapshot.devices) {
      const head = top(d);
      if (!groups.has(head.id)) groups.set(head.id, { id: head.id, device: head, ids: [head.id] });
      if (head.id !== d.id) groups.get(head.id).ids.push(d.id);
    }
    return [...groups.values()];
  };

  core.groupEntities = (snapshot, ids) => snapshot.entities.filter((e) => ids.includes(e.device_id));

  // SmartThings scenes run in Samsung's cloud. They come into Home Assistant without a device.
  core.stScenes = (snapshot) => snapshot.entities.filter((e) => !e.device_id && e.domain === 'scene');

  core.activeMoves = (moves) => (moves || []).filter((m) => !m.undone);

  // Devices in Home Assistant that could be where a SmartThings device went.
  core.candidates = function (live, moves) {
    const stEntries = core.stEntryIds(live);
    const used = new Set(core.activeMoves(moves).map((m) => m.target));
    return live.devices
      .filter((d) => !core.isStDevice(d, stEntries) && !used.has(d.id) && d.entry_type !== 'service' && !d.parent_device_id)
      .sort((a, b) => (b.created_at || 0) - (a.created_at || 0));
  };

  core.entryDomain = function (live, device) {
    const id = core.entriesOf(device)[0];
    const entry = live.entries.find((e) => e.entry_id === id);
    return entry ? entry.domain : null;
  };

  // Look for the device in Home Assistant under its new integration.
  core.findMatches = function (snapDevice, live, moves) {
    const out = [];
    const ieee = core.zigbeeOf(snapDevice) || (snapDevice.diag && snapDevice.diag.eui);
    const serial = snapDevice.kind === 'matter' ? snapDevice.serial_number : null;
    const macs = core.macsOf(snapDevice);
    const zw = snapDevice.diag && snapDevice.diag.zwave;
    const z2m = ieee ? 'zigbee2mqtt_0x' + ieee.replace(/:/g, '') : null;
    // LocalThings keys an appliance on its own device ID, which on some appliances is the SmartThings one.
    const stId = snapDevice.kind === 'appliance' ? core.stIdOf(snapDevice) : null;
    // A device from another brand's cloud: look on that brand's own integration, when the card knows
    // it. The two clouds share no ID, so the card is only sure when the name is the same too, or
    // when it's the only one there (statusOf).
    const brand = core.brandOf(snapDevice);
    const names = [core.deviceName(snapDevice), snapDevice.name].filter(Boolean).map(core.normName);
    const sameName = (d) => [core.deviceName(d), d.name].filter(Boolean).map(core.normName).some((n) => names.includes(n));
    for (const d of core.candidates(live, moves)) {
      let how = null;
      if (ieee && snapDevice.kind !== 'hub') {
        if (core.zigbeeOf(d) === ieee) how = 'zigbee';
        else if ((d.identifiers || []).some((p) => p[0] === 'mqtt' && String(p[1]).toLowerCase() === z2m)) how = 'zigbee';
      }
      if (!how && serial) {
        if (d.serial_number === serial || (d.identifiers || []).some((p) => p[0] === 'matter' && p[1] === 'serial_' + serial)) how = 'serial';
      }
      if (!how && stId && (d.identifiers || []).some((p) => p[0] === 'localthings' && String(p[1]).toLowerCase() === stId.toLowerCase())) how = 'id';
      if (!how && macs.length && core.macsOf(d).some((m) => macs.includes(m))) how = 'mac';
      if (!how && zw && zw.mfr != null && zw.type != null && zw.id != null) {
        const want = `-${zw.mfr}:${zw.type}:${zw.id}`;
        if ((d.identifiers || []).some((p) => p[0] === 'zwave_js' && String(p[1]).endsWith(want))) how = 'zwave';
      }
      if (!how && brand && core.entryDomain(live, d) === brand.domain) how = 'maker';
      if (how) out.push({ device: d, how, sure: how === 'maker' ? sameName(d) : how !== 'zwave' });
    }
    return out;
  };

  core.statusOf = function (group, live, moves) {
    const kind = core.kind(group.device.kind);
    const move = core.activeMoves(moves).find((m) => m.group === group.id);
    if (move) return { status: move.ok ? 'moved' : 'stuck', move };
    if (!kind.moves) return { status: 'stays' };
    const matches = core.findMatches(group.device, live, moves);
    const sure = matches.filter((m) => m.sure);
    if (sure.length === 1 || (matches.length === 1)) return { status: 'found', match: sure[0] || matches[0] };
    const present = live.devices.some((d) => group.ids.includes(d.id));
    return { status: present ? 'waiting' : 'gone', matches };
  };

  // ---------- pairing up entities ----------

  // SmartThings makes every garage door a "door" cover (smartthings/cover.py). A garage door's own
  // integration usually makes a "garage" one (aladdin_connect/cover.py does), so they count as alike.
  core.SIMILAR = [['motion', 'occupancy', 'presence'], ['door', 'window', 'opening', 'garage_door', 'garage'], ['moisture', 'water']];
  core.UNIT_FAMILIES = [
    ['W', 'kW', 'MW', 'mW'], ['Wh', 'kWh', 'MWh', 'mWh', 'GJ', 'MJ'], ['°C', '°F', 'K'],
    ['V', 'mV'], ['A', 'mA'], ['L', 'mL', 'm³', 'ft³', 'gal'], ['hPa', 'kPa', 'Pa', 'mbar', 'bar', 'psi', 'inHg', 'mmHg'],
  ];
  core.sameUnitFamily = (a, b) => a === b || core.UNIT_FAMILIES.some((f) => f.includes(a) && f.includes(b));
  const similarClass = (a, b) => core.SIMILAR.some((f) => f.includes(a) && f.includes(b));
  core.normName = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

  core.scorePair = function (o, n) {
    if (o.domain !== n.domain) return -Infinity; // an entity ID can't change its domain
    let score = 0;
    const oc = o.device_class || null;
    const nc = n.device_class || null;
    if (oc === nc) score += 4;
    else if (oc && nc && similarClass(oc, nc)) score += 1;
    else score -= o.domain === 'sensor' || o.domain === 'binary_sensor' ? 6 : 2;
    const ou = o.unit || null;
    const nu = n.unit || null;
    if (ou === nu) score += ou ? 2 : 1;
    else if (!(ou && nu && core.sameUnitFamily(ou, nu))) score -= 2;
    if ((o.state_class || null) === (n.state_class || null)) score += 1;
    if ((o.entity_category || null) === (n.entity_category || null)) score += 1;
    else score -= 1;
    const on = core.normName(o.original_name);
    const nn = core.normName(n.original_name);
    if (on === nn) score += 2;
    else if (on && nn && (on.includes(nn) || nn.includes(on))) score += 1;
    if (n.disabled_by) score -= 1;
    return score;
  };
  core.MIN_SCORE = 3;

  // Best one-to-one pairs: old entity registry id -> new entity registry id.
  core.matchEntities = function (olds, news) {
    const pairs = [];
    for (const o of olds) {
      for (const n of news) {
        const s = core.scorePair(o, n);
        if (s >= core.MIN_SCORE) pairs.push({ o, n, s });
      }
    }
    pairs.sort((a, b) => b.s - a.s || a.o.entity_id.localeCompare(b.o.entity_id) || a.n.entity_id.localeCompare(b.n.entity_id));
    const usedOld = new Set();
    const usedNew = new Set();
    const out = {};
    for (const p of pairs) {
      if (usedOld.has(p.o.id) || usedNew.has(p.n.id)) continue;
      usedOld.add(p.o.id);
      usedNew.add(p.n.id);
      out[p.o.id] = p.n.id;
    }
    return out;
  };

  // ---------- the move ----------

  // A SmartThings entity that's still in Home Assistant's list but no longer working there
  // (the device was removed from SmartThings, or the integration has stopped).
  // After the cutoff, SmartThings can still look loaded until Home Assistant restarts, with its
  // entities unavailable: those are leftovers too.
  core.isLeftover = function (entity, live, now) {
    const entry = live.entries.find((e) => e.entry_id === entity.config_entry_id);
    if (!entry || entry.state !== 'loaded') return true;
    const state = live.states[entity.entity_id];
    if (state && state.attributes && state.attributes.restored) return true;
    return Boolean(now && core.daysLeft(now) < 0 && state && state.state === 'unavailable');
  };

  // Replace old device and entity registry ids anywhere in an automation, script or scene.
  // They're random 32-character ids, so an exact match can't hit anything else.
  core.rewrite = function (value, map) {
    let changed = 0;
    const walk = (v) => {
      if (typeof v === 'string') {
        if (Object.prototype.hasOwnProperty.call(map, v)) { changed++; return map[v]; }
        let out = v;
        for (const [from, to] of Object.entries(map)) {
          if (out.includes(from)) { out = out.split(from).join(to); changed++; }
        }
        return out;
      }
      if (Array.isArray(v)) return v.map(walk);
      if (v && typeof v === 'object') {
        const o = {};
        for (const [k, x] of Object.entries(v)) o[k] = walk(x);
        return o;
      }
      return v;
    };
    const result = walk(value);
    return { value: result, changed };
  };

  // Which of these ids (registry ids, or entity IDs like light.kitchen) does a config use?
  core.mentions = function (config, ids) {
    const text = JSON.stringify(config || {});
    return ids.filter((id) => {
      if (!id) return false;
      if (!id.includes('.')) return text.includes(id);
      const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp('(^|[^a-z0-9_.])' + escaped + '(?![a-z0-9_])').test(text);
    });
  };

  // Work out every change, before anything is changed. Nothing here talks to Home Assistant.
  core.planMove = function (input) {
    const { snapshot, group, target, live, ext, pairs, configs, moves, haVersion, now } = input;
    const blockers = [];
    const warnings = [];
    const steps = [];
    const removals = [];
    const renames = [];
    const extras = [];
    const oldEntities = core.groupEntities(snapshot, group.ids);
    const liveById = new Map(live.entities.map((e) => [e.id, e]));
    const liveByEntityId = new Map(live.entities.map((e) => [e.entity_id, e]));
    const stEntries = core.stEntryIds(live);
    const head = group.device;
    const family = core.familyIds(live, target.id);

    if (core.isStDevice(target, stEntries)) blockers.push('That device is from SmartThings. Pick the one from its new integration.');
    const usedBy = core.activeMoves(moves).find((m) => m.target === target.id && m.group !== group.id);
    if (usedBy) blockers.push(`That device already took over from “${usedBy.name}”.`);

    const moved = [];
    const unmatched = [];
    const usedNew = new Set();
    let stillThere = false;
    for (const o of oldEntities) {
      const newId = pairs[o.id];
      if (!newId) { unmatched.push(o); continue; }
      const n = liveById.get(newId);
      if (!n || !family.includes(n.device_id)) { blockers.push(`The entity picked for ${o.entity_id} isn’t on that device any more.`); continue; }
      if (usedNew.has(n.id)) { blockers.push(`${n.entity_id} is picked twice. Pick it once.`); continue; }
      usedNew.add(n.id);
      if (core.domainOf(n.entity_id) !== o.domain) { blockers.push(`${n.entity_id} can’t take over ${o.entity_id}: they’re different kinds of entity.`); continue; }
      const holder = liveByEntityId.get(o.entity_id);
      if (holder && holder.id !== n.id) {
        if (holder.platform === core.DOMAIN) {
          if (core.isLeftover(holder, live, now)) removals.push(holder);
          else stillThere = true;
        } else {
          blockers.push(`${o.entity_id} is already used by another entity. Rename that one first, or don’t move this one.`);
        }
      }
      moved.push({ o, n, x: ext[n.entity_id] || {} });
    }
    if (stillThere && head.kind === 'appliance') {
      // Removing an appliance from SmartThings resets its Wi-Fi (LocalThings' README), so it has to
      // stay there. It can move once SmartThings stops providing it in Home Assistant.
      blockers.push(`SmartThings still has “${core.deviceName(head)}” in Home Assistant. Keep it in the SmartThings app: removing it there resets its Wi-Fi. You can move it once the free SmartThings connection ends after 15 December (if SmartThings still looks connected then, restart Home Assistant). To move it sooner, move everything else first, then delete the SmartThings integration in Home Assistant’s Settings > Devices & services. That doesn’t remove your appliances from SmartThings.`);
    } else if (stillThere) {
      blockers.push(`SmartThings still has “${core.deviceName(head)}”. Remove it in the SmartThings app first (it goes from Home Assistant too), then come back. If SmartThings has already stopped working for you, restart Home Assistant and try again.`);
    }
    if (!moved.length) blockers.push('None of the entities are paired up, so there’s nothing to move.');

    for (const h of removals) {
      steps.push({
        label: `Remove the old SmartThings entity ${h.entity_id}`,
        call: { ws: { type: 'config/entity_registry/remove', entity_id: h.entity_id } },
        undo: null,
      });
    }

    for (const { o, n, x } of moved) {
      const upd = { type: 'config/entity_registry/update', entity_id: n.entity_id };
      const undo = { type: 'config/entity_registry/update', entity_id: o.entity_id };
      const names = core.namesFor(o, head, snapshot.ha, haVersion);
      if (n.entity_id !== o.entity_id) { upd.new_entity_id = o.entity_id; undo.new_entity_id = n.entity_id; }
      if (names.name != null && names.name !== n.name) { upd.name = names.name; undo.name = n.name != null ? n.name : null; }
      if (o.icon != null && o.icon !== n.icon) { upd.icon = o.icon; undo.icon = n.icon != null ? n.icon : null; }
      if (o.area_id && o.area_id !== n.area_id) { upd.area_id = o.area_id; undo.area_id = n.area_id || null; }
      const labels = uniq([...(n.labels || []), ...(o.labels || [])]);
      if (labels.length !== (n.labels || []).length) { upd.labels = labels; undo.labels = n.labels || []; }
      if (names.aliases.some((a) => a != null)) { upd.aliases = names.aliases; undo.aliases = x.aliases || []; }
      if (o.hidden_by === 'user' && !n.hidden_by) { upd.hidden_by = 'user'; undo.hidden_by = null; }
      if (n.disabled_by && !o.disabled_by) { upd.disabled_by = null; undo.disabled_by = 'user'; }
      const sensorOld = (o.options && o.options.sensor) || {};
      const want = {};
      for (const key of ['unit_of_measurement', 'display_precision']) if (sensorOld[key] != null) want[key] = sensorOld[key];
      if (o.domain === 'sensor' && Object.keys(want).length) {
        const current = (n.options && n.options.sensor) || {};
        upd.options_domain = 'sensor'; upd.options = { ...current, ...want };
        undo.options_domain = 'sensor'; undo.options = current;
      }
      renames.push({
        label: n.entity_id === o.entity_id ? `Update ${o.entity_id}` : `${n.entity_id} becomes ${o.entity_id}`,
        call: { ws: upd },
        undo: { ws: undo },
      });
      for (const assistant of core.ASSISTANTS) {
        const was = o.options && o.options[assistant] && o.options[assistant].should_expose;
        const now = n.options && n.options[assistant] && n.options[assistant].should_expose;
        if (typeof was === 'boolean' && was !== now) {
          extras.push({
            label: `${was ? 'Share' : 'Don’t share'} ${o.entity_id} with ${core.assistantName(assistant)}, like before`,
            call: { ws: { type: 'homeassistant/expose_entity', assistants: [assistant], entity_ids: [o.entity_id], should_expose: was } },
            undo: typeof now === 'boolean' ? { ws: { type: 'homeassistant/expose_entity', assistants: [assistant], entity_ids: [o.entity_id], should_expose: now } } : null,
          });
        }
      }
      if (o.unit && n.unit && !core.sameUnitFamily(o.unit, n.unit)) {
        warnings.push(`${o.entity_id} was in ${o.unit} and the new one reports ${n.unit}. Its long-term graphs may stop until you fix the unit.`);
      }
      if (o.state_class && n.state_class && o.state_class !== n.state_class) {
        warnings.push(`${o.entity_id} keeps its history, but the new one counts it differently (${n.state_class}, was ${o.state_class}). Check its graphs after the move.`);
      }
    }
    steps.push(...renames);

    const devUpd = { type: 'config/device_registry/update', device_id: target.id };
    const devUndo = { type: 'config/device_registry/update', device_id: target.id };
    const wantName = head.name_by_user || head.name;
    let devChanged = false;
    if (wantName && wantName !== core.deviceName(target)) { devUpd.name_by_user = wantName; devUndo.name_by_user = target.name_by_user || null; devChanged = true; }
    if (head.area_id && head.area_id !== target.area_id) { devUpd.area_id = head.area_id; devUndo.area_id = target.area_id || null; devChanged = true; }
    const devLabels = uniq([...(target.labels || []), ...(head.labels || [])]);
    if (devLabels.length !== (target.labels || []).length) { devUpd.labels = devLabels; devUndo.labels = target.labels || []; devChanged = true; }
    if (devChanged) {
      steps.push({ label: `The new device gets the name “${wantName}”${head.area_id ? ' and its room' : ''}`, call: { ws: devUpd }, undo: { ws: devUndo } });
    }
    steps.push(...extras);

    // Automations, scripts and scenes that point at the device itself (not just its entities)
    // keep working once those ids point at the new device. Moves done before count too: an
    // automation that also used another SmartThings device gets both fixed at once.
    const own = {};
    for (const id of group.ids) own[id] = target.id;
    for (const { o, n } of moved) own[o.id] = n.id;
    const map = {};
    for (const m of core.activeMoves(moves)) if (m.ok && m.map && m.group !== group.id) Object.assign(map, m.map);
    Object.assign(map, own);
    // Home Assistant won't save an automation that names a device or entity it doesn't have. So
    // one that still names a SmartThings device that's gone (and not moved yet) has to wait.
    const liveDevices = new Set(live.devices.map((d) => d.id));
    const liveEntities = new Set(live.entities.map((e) => e.id));
    const goneDevice = {};
    for (const d of snapshot.devices) if (!liveDevices.has(d.id) && !(d.id in map)) goneDevice[d.id] = d;
    for (const e of snapshot.entities) {
      const d = snapshot.devices.find((x) => x.id === e.device_id);
      if (d && !liveEntities.has(e.id) && !(e.id in map)) goneDevice[e.id] = d;
    }
    const unmatchedIds = unmatched.map((e) => e.id);
    const unmatchedEntityIds = unmatched.map((e) => e.entity_id);
    const updates = [];
    const handEdits = [];
    const breaks = [];
    const waiting = [];
    for (const c of configs) {
      const body = c.config || c.yaml;
      const lost = body ? core.mentions(body, unmatchedIds.concat(unmatchedEntityIds)) : [];
      if (lost.length) breaks.push({ ...c, lost: uniq(lost.map((id) => (unmatched.find((e) => e.id === id) || {}).entity_id || id)) });
      if (!c.config) {
        // Written in YAML: the card can't change it. Say so if it points at the device itself
        // (or if the card couldn't read it to tell).
        if (!c.yaml || core.mentions(c.yaml, Object.keys(map)).length) handEdits.push(c);
        continue;
      }
      const hits = core.mentions(c.config, Object.keys(own));
      if (!hits.length) continue;
      const { value } = core.rewrite(c.config, map);
      const stale = core.mentions(value, Object.keys(goneDevice));
      if (stale.length) {
        const others = uniq(stale.map((id) => goneDevice[id]).filter((d) => !group.ids.includes(d.id)).map((d) => core.deviceName(d)));
        waiting.push({ kind: c.kind, id: c.id, name: c.name, waitingFor: others });
        continue;
      }
      updates.push({
        label: `Update the ${c.kind} “${c.name}”`,
        call: { rest: { method: 'POST', path: core.configPath(c), body: value } },
        undo: { rest: { method: 'POST', path: core.configPath(c), body: clone(c.config) } },
        ref: { kind: c.kind, id: c.id, name: c.name },
        soft: true, // if Home Assistant won't take it, say so and carry on with the move
      });
    }
    steps.push(...updates);

    return {
      ok: blockers.length === 0, blockers: uniq(blockers), warnings: uniq(warnings), steps,
      moved: moved.map(({ o, n }) => ({ from: o.entity_id, to: n.entity_id, oldId: o.id, newId: n.id })),
      unmatched: unmatched.map((e) => e.entity_id), removals: removals.map((e) => e.entity_id),
      updates: updates.map((u) => u.ref), breaks: breaks.map((b) => ({ kind: b.kind, id: b.id, name: b.name, lost: b.lost })),
      handEdits: uniq(handEdits.map((c) => c.name)), waiting, map: own,
    };
  };

  core.assistantName = (a) => ({ conversation: 'Assist', 'cloud.alexa': 'Alexa', 'cloud.google_assistant': 'Google Assistant' }[a] || a);

  core.call = function (api, c) {
    if (c.ws) return api.ws(clone(c.ws));
    return api.rest(c.rest.method, c.rest.path, clone(c.rest.body));
  };

  // Do the steps in order and stop at the first one that fails. What's done can be undone.
  // A soft step (saving an automation) can fail without stopping the move: it's reported instead.
  core.run = async function (api, steps, onStep) {
    const done = [];
    const skipped = [];
    for (let i = 0; i < steps.length; i++) {
      if (onStep) onStep(i, 'start');
      try {
        await core.call(api, steps[i].call);
      } catch (err) {
        if (steps[i].soft) {
          skipped.push({ index: i, label: steps[i].label, name: steps[i].ref ? steps[i].ref.name : steps[i].label, error: core.errorText(err) });
          if (onStep) onStep(i, 'skip', err);
          continue;
        }
        if (onStep) onStep(i, 'fail', err);
        return { ok: false, done, skipped, failed: { index: i, label: steps[i].label, error: core.errorText(err) } };
      }
      done.push(steps[i]);
      if (onStep) onStep(i, 'ok');
    }
    return { ok: true, done, skipped };
  };

  core.undoSteps = (done) => done
    .map((s, index) => ({ s, index }))
    .reverse()
    .filter(({ s }) => s.undo)
    .map(({ s, index }) => ({ label: 'Undo: ' + s.label, call: s.undo, index }));

  // After undoing (all or part of) a move, keep only what's still to undo.
  core.afterUndo = function (move, result) {
    const undone = new Set(result.done.map((s) => s.index));
    move.done = move.done.filter((s, i) => !undone.has(i));
    if (result.ok) { move.undone = true; move.undoFailed = null; } else move.undoFailed = result.failed;
    return move;
  };

  core.apiFrom = (hass) => ({
    ws: (msg) => hass.callWS(msg),
    rest: (method, path, body) => hass.callApi(method, path, body),
    states: () => hass.states,
  });

  // Everything a move needs, read fresh from Home Assistant. Reading only.
  core.gatherMove = async function (api, snapshot, group, targetId) {
    const live = await core.readLive(api);
    const target = live.devices.find((d) => d.id === targetId);
    if (!target) throw new Error('That device isn’t in Home Assistant any more.');
    const family = core.familyIds(live, target.id);
    const ext = await core.extended(api, live.entities.filter((e) => family.includes(e.device_id)).map((e) => e.entity_id));
    let refs = {};
    const present = group.ids.filter((id) => live.devices.some((d) => d.id === id));
    if (present.length) refs = await core.findRefs(api, live, present);
    for (const c of snapshot.configs || []) {
      if (refs[c.entity_id] || !(c.devices || []).some((id) => group.ids.includes(id))) continue;
      refs[c.entity_id] = { kind: c.kind, entity_id: c.entity_id, name: c.name, id: c.id, devices: c.devices };
    }
    const configs = await core.loadConfigs(api, refs);
    return { live, target, ext, configs, news: core.newEntities(live, ext, target.id) };
  };

  core.prepareMove = async function (api, snapshot, group, targetId, pairs, moves, haVersion) {
    const g = await core.gatherMove(api, snapshot, group, targetId);
    const plan = core.planMove({ snapshot, group, target: g.target, live: g.live, ext: g.ext, pairs, configs: g.configs, moves, haVersion });
    return { plan, live: g.live, target: g.target };
  };

  core.newEntities = function (live, ext, targetId) {
    const family = core.familyIds(live, targetId);
    return live.entities
      .filter((e) => family.includes(e.device_id))
      .map((e) => core.entityInfo(e, ext[e.entity_id], live.states[e.entity_id]));
  };

  core.moveRecord = function (group, target, plan, result, now) {
    return {
      group: group.id, name: core.deviceName(group.device), target: target.id, targetName: core.deviceName(target),
      at: now.toISOString(), moved: plan.moved, map: plan.map, done: result.done, ok: result.ok,
      failed: result.failed || null, skipped: result.skipped || [], undone: false,
    };
  };

  // ---------- saving ----------

  core.load = async function (api) {
    try {
      const r = await api.ws({ type: 'frontend/get_user_data', key: core.STORE_KEY });
      const v = r && r.value;
      if (v && typeof v === 'object') return { snapshot: v.snapshot || null, moves: Array.isArray(v.moves) ? v.moves : [] };
    } catch (err) { /* nothing saved yet */ }
    return { snapshot: null, moves: [] };
  };

  core.save = async function (api, data) {
    const value = { saved: new Date().toISOString(), app: core.VERSION, snapshot: data.snapshot, moves: data.moves };
    const size = JSON.stringify(value).length;
    if (size > core.MAX_SAVE) throw new Error('The snapshot is too big to keep in Home Assistant. Download a copy instead.');
    await api.ws({ type: 'frontend/set_user_data', key: core.STORE_KEY, value });
  };

  core.fileName = (date) => `smartthings-snapshot-${date.toISOString().slice(0, 10)}.json`;

  // ---------- browser part ----------

  if (typeof module === 'object' && module.exports) {
    module.exports = core;
    return;
  }

  // ---------- the card ----------

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many || one + 's'}`;

  const STYLE = `
    :host { display: block; container-type: inline-size; }
    ha-card { display: block; padding: 20px 20px 16px; color: var(--primary-text-color); }
    .top { display: flex; gap: 16px; align-items: flex-start; justify-content: space-between; flex-wrap: wrap; }
    h1 { margin: 0; font-size: 1.5em; font-weight: 500; line-height: 1.25; letter-spacing: 0; }
    .when { display: grid; grid-template-columns: auto auto; align-items: center; gap: 0 10px; text-align: left; }
    .date { grid-row: span 2; width: 48px; border-radius: 8px; overflow: hidden; text-align: center;
      border: 1px solid var(--divider-color); background: var(--card-background-color); line-height: 1; }
    .date b { display: block; background: var(--error-color, #db4437); color: #fff; font-size: 0.7em; padding: 4px 0 3px; font-weight: 600; }
    .date span { display: block; font-size: 1.35em; padding: 5px 0 6px; font-weight: 500; }
    .when strong { font-weight: 600; }
    .when small { color: var(--secondary-text-color); }
    p { margin: 0 0 10px; line-height: 1.5; }
    .intro { margin: 12px 0 4px; max-width: 70ch; }
    .muted, .note { color: var(--secondary-text-color); }
    .note { font-size: 0.92em; }
    section.step { border-top: 1px solid var(--divider-color); margin-top: 16px; padding-top: 16px; }
    h2 { display: flex; align-items: center; gap: 10px; margin: 0 0 10px; font-size: 1.15em; font-weight: 500; }
    h2 .n { flex: none; width: 26px; height: 26px; border-radius: 50%; display: inline-grid; place-items: center;
      font-size: 0.85em; font-weight: 600; background: var(--primary-color); color: var(--text-primary-color, #fff); }
    h2 .n.done { background: var(--success-color, #43a047); }
    h3 { margin: 0 0 8px; font-size: 1.05em; font-weight: 500; }
    .buttons { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0 4px; align-items: center; }
    button { font: inherit; font-size: 0.95em; font-weight: 500; min-height: 36px; padding: 0 16px; border-radius: 18px; cursor: pointer;
      border: 1px solid var(--divider-color); background: none; color: var(--primary-color); }
    button.primary { background: var(--primary-color); border-color: var(--primary-color); color: var(--text-primary-color, #fff); }
    button.danger { color: var(--error-color, #db4437); }
    button:hover:not([disabled]) { background: rgba(127, 127, 127, 0.12); }
    button.primary:hover:not([disabled]) { filter: brightness(1.08); background: var(--primary-color); }
    button[disabled] { opacity: 0.45; cursor: default; }
    button:focus-visible, select:focus-visible, a:focus-visible, summary:focus-visible, [tabindex]:focus-visible {
      outline: 2px solid var(--primary-color); outline-offset: 2px; }
    a { color: var(--primary-color); }
    select { font: inherit; font-size: 0.95em; min-height: 36px; max-width: 100%; padding: 0 8px; border-radius: 6px;
      border: 1px solid var(--divider-color); background: var(--card-background-color); color: var(--primary-text-color); }
    details.kind { border: 1px solid var(--divider-color); border-radius: 12px; margin: 10px 0; }
    details.kind > summary { cursor: pointer; padding: 12px 14px; font-weight: 500; list-style-position: inside; }
    details.kind > summary .tally { color: var(--secondary-text-color); font-weight: 400; }
    .kind-body { padding: 0 14px 12px; }
    ol.how { margin: 0 0 8px; padding-left: 22px; line-height: 1.5; }
    ol.how li { margin: 2px 0; }
    .links { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 0 0 10px; font-size: 0.92em; }
    ul.devices { list-style: none; margin: 0; padding: 0; }
    li.device { border-top: 1px solid var(--divider-color); padding: 10px 0; }
    .row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
    .row .name { font-weight: 500; }
    .row .area { color: var(--secondary-text-color); font-size: 0.92em; }
    .row .grow { flex: 1 1 auto; }
    .note.brand { margin: 6px 0 0; }
    .status { display: inline-flex; align-items: center; gap: 6px; font-size: 0.92em; color: var(--secondary-text-color); }
    .status::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: var(--disabled-text-color, #9e9e9e); flex: none; }
    .status.found { color: var(--primary-text-color); }
    .status.found::before { background: var(--primary-color); }
    .status.moved::before { background: var(--success-color, #43a047); }
    .status.stuck::before { background: var(--error-color, #db4437); }
    .panel { margin: 10px 0 4px; padding: 14px; border-radius: 10px; background: var(--secondary-background-color, rgba(127,127,127,0.08)); }
    table { border-collapse: collapse; width: 100%; margin: 6px 0 12px; font-size: 0.95em; }
    th { text-align: left; font-weight: 500; color: var(--secondary-text-color); padding: 4px 8px 6px 0; }
    td { padding: 6px 8px 6px 0; vertical-align: top; border-top: 1px solid var(--divider-color); }
    td.old { width: 45%; overflow-wrap: anywhere; }
    code { font-size: 0.92em; overflow-wrap: anywhere; }
    td small, .sub { display: block; color: var(--secondary-text-color); font-size: 0.88em; }
    ul.list { margin: 4px 0 10px; padding-left: 20px; line-height: 1.5; }
    .box { border-left: 4px solid var(--info-color, #039be5); padding: 8px 12px; margin: 8px 0; border-radius: 4px; background: var(--card-background-color); }
    .box.stop { border-left-color: var(--error-color, #db4437); }
    .box.warn { border-left-color: var(--warning-color, #f9a825); }
    .box.good { border-left-color: var(--success-color, #43a047); }
    .box p:last-child, .box ul:last-child { margin-bottom: 0; }
    ol.progress { list-style: none; padding: 0; margin: 6px 0; font-size: 0.95em; }
    ol.progress li { padding: 2px 0 2px 22px; position: relative; }
    ol.progress li::before { content: '○'; position: absolute; left: 0; color: var(--secondary-text-color); }
    ol.progress li.doing::before { content: '◔'; color: var(--primary-color); }
    ol.progress li.ok::before { content: '✓'; color: var(--success-color, #43a047); }
    ol.progress li.fail::before { content: '✕'; color: var(--error-color, #db4437); }
    ol.progress li.skip::before { content: '!'; color: var(--warning-color, #f9a825); font-weight: 700; }
    footer { margin-top: 18px; padding-top: 12px; border-top: 1px solid var(--divider-color); font-size: 0.85em; color: var(--secondary-text-color);
      display: flex; flex-wrap: wrap; gap: 4px 16px; }
    .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
    @container (max-width: 520px) { ha-card { padding: 16px 14px 12px; } td.old { width: auto; } table, tbody, tr, td { display: block; } thead { display: none; }
      td { border-top: none; padding: 2px 0; } tr { border-top: 1px solid var(--divider-color); padding: 6px 0; }
      .row .grow { flex-basis: 100%; height: 0; } }
  `;

  class DoneWithSmartThingsCard extends HTMLElement {
    constructor() {
      super();
      this.attachShadow({ mode: 'open' });
      this._s = { data: null, live: null, busy: null, error: null, notice: null, review: null, pick: null, result: null, open: {} };
      this.shadowRoot.addEventListener('click', (e) => this._onClick(e));
      this.shadowRoot.addEventListener('change', (e) => this._onChange(e));
      this.shadowRoot.addEventListener('toggle', (e) => this._onToggle(e), true);
    }

    static getStubConfig() { return {}; }
    setConfig(config) { this._config = config || {}; }
    getCardSize() { return 12; }
    getGridOptions() { return { columns: 'full', min_columns: 6 }; }

    set hass(hass) {
      const first = !this._hass;
      this._hass = hass;
      if (first) this._start();
    }
    get hass() { return this._hass; }

    connectedCallback() { if (this._s.data) this._subscribe(); this._render(); }
    disconnectedCallback() { this._unsubscribe(); }

    get _api() { return core.apiFrom(this._hass); }
    get _tooOld() { return core.haTooOld(this._hass && this._hass.config && this._hass.config.version); }
    get _admin() { return Boolean(this._hass && this._hass.user && this._hass.user.is_admin); }
    get _lang() { return (this._hass && ((this._hass.locale && this._hass.locale.language) || this._hass.language)) || undefined; }

    async _start() {
      this._render();
      if (!this._admin) return;
      try {
        const [data, live] = await Promise.all([core.load(this._api), core.readLive(this._api)]);
        this._s.data = data;
        this._s.live = live;
      } catch (err) {
        this._s.error = core.errorText(err);
      }
      this._subscribe();
      this._render();
    }

    _subscribe() {
      const conn = this._hass && this._hass.connection;
      if (!conn || this._unsub || !this.isConnected) return;
      this._unsub = [];
      for (const type of ['device_registry_updated', 'entity_registry_updated']) {
        Promise.resolve(conn.subscribeEvents(() => this._soon(), type))
          .then((u) => { if (this._unsub) this._unsub.push(u); else if (typeof u === 'function') u(); })
          .catch(() => {});
      }
    }

    _unsubscribe() {
      for (const u of this._unsub || []) { try { u(); } catch (err) { /* already gone */ } }
      this._unsub = null;
    }

    _soon() { clearTimeout(this._timer); this._timer = setTimeout(() => this._refresh(), 600); }

    async _refresh() {
      if (this._s.busy) { this._soon(); return; }
      try { this._s.live = await core.readLive(this._api); } catch (err) { return; }
      // Don't redraw under someone who is reviewing or picking: it would close their list.
      if (!this._s.review && !this._s.pick) this._render();
    }

    _groups() { return this._s.data && this._s.data.snapshot ? core.groups(this._s.data.snapshot) : []; }
    _group(id) { return this._groups().find((g) => g.id === id); }

    _date(iso, withTime) {
      const d = new Date(iso);
      const date = d.toLocaleDateString(this._lang, { day: 'numeric', month: 'long', year: 'numeric' });
      return withTime ? `${date} at ${d.toLocaleTimeString(this._lang, { hour: '2-digit', minute: '2-digit' })}` : date;
    }

    _areaName(id) {
      const snap = this._s.data && this._s.data.snapshot;
      return (snap && snap.areas && snap.areas[id]) || '';
    }

    _deviceById(id) { return this._s.live && this._s.live.devices.find((d) => d.id === id); }

    _integration(device) {
      const domain = this._s.live ? core.entryDomain(this._s.live, device) : null;
      const names = { zha: 'ZHA', mqtt: 'Zigbee2MQTT', zwave_js: 'Z-Wave JS', matter: 'Matter', samsungtv: 'Samsung Smart TV', localthings: 'LocalThings', aladdin_connect: 'Aladdin Connect' };
      return names[domain] || domain || '';
    }

    // ---------- actions ----------

    _onToggle(e) {
      const d = e.target;
      if (d && d.dataset && d.dataset.kind) this._s.open[d.dataset.kind] = d.open;
    }

    _onChange(e) {
      const t = e.target;
      if (t.dataset.pair && this._s.review && this._s.review.gathered) {
        this._s.review.pairs[t.dataset.pair] = t.value || null;
        this._plan();
        this._focus = 'pair-' + t.dataset.pair;
        this._render();
      }
    }

    _onClick(e) {
      const el = e.target.closest('[data-action]');
      if (!el || el.disabled) return;
      const a = el.dataset.action;
      const g = el.dataset.group;
      if (a === 'snapshot') this._snapshot();
      else if (a === 'download') this._download();
      else if (a === 'review') this._openReview(g, el.dataset.target, el.dataset.how);
      else if (a === 'pick') { this._s.pick = g; this._s.review = null; this._s.result = null; this._focus = 'pick'; this._render(); }
      else if (a === 'pick-go') {
        const sel = this.shadowRoot.querySelector('select[data-pick]');
        if (sel && sel.value) this._openReview(g, sel.value, 'picked');
      } else if (a === 'cancel') { this._s.review = null; this._s.pick = null; this._focus = 'dev-' + g; this._render(); }
      else if (a === 'move') this._move();
      else if (a === 'undo') this._undo(g);
      else if (a === 'check') this._refresh();
      else if (a === 'dismiss') { this._s.result = null; this._s.notice = null; this._render(); }
    }

    async _snapshot() {
      this._s.busy = 'snapshot';
      this._s.notice = null;
      this._render();
      try {
        const fresh = await core.takeSnapshot(this._api, new Date(), this._hass.config && this._hass.config.version);
        const snapshot = core.mergeSnapshot(this._s.data.snapshot, fresh);
        this._s.data.snapshot = snapshot;
        this._s.live = await core.readLive(this._api);
        try {
          await core.save(this._api, this._s.data);
          this._s.notice = { kind: 'good', text: `Snapshot taken: ${plural(snapshot.devices.length, 'device')}. Nothing in Home Assistant was changed.` };
        } catch (err) {
          this._s.notice = { kind: 'warn', text: `Snapshot taken, but it couldn’t be kept in Home Assistant (${core.errorText(err)}). Download a copy now.` };
        }
      } catch (err) {
        this._s.notice = { kind: 'stop', text: `The snapshot didn’t work: ${core.errorText(err)}` };
      }
      this._s.busy = null;
      this._focus = 'notice';
      this._render();
    }

    _download() {
      const snap = this._s.data && this._s.data.snapshot;
      if (!snap) return;
      const blob = new Blob([JSON.stringify({ snapshot: snap, moves: this._s.data.moves }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = core.fileName(new Date(snap.taken));
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    }

    async _openReview(groupId, targetId, how) {
      const group = this._group(groupId);
      if (!group || !targetId) return;
      this._s.pick = null;
      this._s.result = null;
      this._s.review = { groupId, targetId, how, loading: true };
      this._render();
      try {
        const gathered = await core.gatherMove(this._api, this._s.data.snapshot, group, targetId);
        const olds = core.groupEntities(this._s.data.snapshot, group.ids);
        this._s.review = { groupId, targetId, how, gathered, olds, pairs: core.matchEntities(olds, gathered.news) };
        this._plan();
      } catch (err) {
        this._s.review = { groupId, targetId, how, error: core.errorText(err) };
      }
      this._focus = 'review';
      this._render();
    }

    _plan() {
      const r = this._s.review;
      const g = r.gathered;
      r.plan = core.planMove({ snapshot: this._s.data.snapshot, group: this._group(r.groupId), target: g.target, live: g.live,
        ext: g.ext, pairs: r.pairs, configs: g.configs, moves: this._s.data.moves, haVersion: this._hass.config && this._hass.config.version,
        now: new Date() });
    }

    async _move() {
      const r = this._s.review;
      if (!r || !r.plan || !r.plan.ok || this._s.busy) return;
      const group = this._group(r.groupId);
      this._s.busy = 'moving';
      this._render();
      let plan;
      try {
        r.gathered = await core.gatherMove(this._api, this._s.data.snapshot, group, r.targetId);
        this._plan();
        plan = r.plan;
      } catch (err) {
        r.error = core.errorText(err);
      }
      if (!plan || !plan.ok) { this._s.busy = null; this._render(); return; }
      r.progress = plan.steps.map((s) => ({ label: s.label, status: 'todo' }));
      this._render();
      const result = await core.run(this._api, plan.steps, (i, status) => {
        r.progress[i].status = status === 'start' ? 'doing' : status;
        this._say(status === 'ok' ? `Done: ${r.progress[i].label}` : '');
        this._render();
      });
      const record = core.moveRecord(group, r.gathered.target, plan, result, new Date());
      this._s.data.moves.push(record);
      let saveError = null;
      try { await core.save(this._api, this._s.data); } catch (err) { saveError = core.errorText(err); }
      this._s.busy = null;
      this._s.review = null;
      this._s.result = { groupId: group.id, ok: result.ok, failed: result.failed, moved: plan.moved.length,
        updates: plan.updates.length - (result.skipped || []).length, skipped: result.skipped || [],
        target: core.deviceName(r.gathered.target), saveError };
      try { this._s.live = await core.readLive(this._api); } catch (err) { /* keep the last list */ }
      this._focus = 'result';
      this._render();
    }

    async _undo(groupId) {
      const move = core.activeMoves(this._s.data.moves).find((m) => m.group === groupId);
      if (!move || this._s.busy) return;
      this._s.busy = 'undoing';
      this._s.result = null;
      this._render();
      const result = await core.run(this._api, core.undoSteps(move.done));
      core.afterUndo(move, result);
      try { await core.save(this._api, this._s.data); } catch (err) { /* shown below if it matters */ }
      this._s.busy = null;
      this._s.result = { groupId, undo: true, ok: result.ok, failed: result.failed };
      try { this._s.live = await core.readLive(this._api); } catch (err) { /* keep the last list */ }
      this._focus = 'result';
      this._render();
    }

    _say(text) {
      const live = this.shadowRoot.querySelector('.sr');
      if (live) live.textContent = text;
    }

    // ---------- drawing ----------

    _render() {
      const html = [`<style>${STYLE}</style><ha-card>`];
      html.push(this._header());
      if (!this._hass) html.push('<p class="muted">Loading…</p>');
      else if (!this._admin) html.push('<div class="box warn"><p>Only an administrator can move devices. Ask whoever set up this Home Assistant to open this card.</p></div>');
      else if (this._s.error) html.push(`<div class="box stop"><p>The card couldn’t read your devices: ${esc(this._s.error)}</p></div>`);
      else if (!this._s.data || !this._s.live) html.push('<p class="muted">Reading your devices…</p>');
      else html.push(this._stepSnapshot(), this._stepMove(), this._stepFinish());
      html.push(this._footer(), '<div class="sr" aria-live="polite"></div></ha-card>');
      const focusKey = this._focus;
      this.shadowRoot.innerHTML = html.join('');
      this._focus = null;
      if (focusKey) {
        const el = this.shadowRoot.querySelector(`[data-focus="${focusKey}"]`);
        if (el) { el.focus({ preventScroll: false }); }
      }
    }

    _header() {
      const days = core.daysLeft(new Date());
      let line;
      if (days > 1) line = `<strong>${days} days left</strong><small>SmartThings’ free connection to Home Assistant ends after 15 December 2026</small>`;
      else if (days === 1) line = '<strong>1 day left</strong><small>SmartThings’ free connection to Home Assistant ends after tomorrow</small>';
      else if (days === 0) line = '<strong>Last day</strong><small>SmartThings’ free connection to Home Assistant ends after today</small>';
      else line = '<strong>The free connection has ended</strong><small>Without the paid plan, SmartThings no longer works in Home Assistant. You can still move your devices.</small>';
      return `<div class="top"><h1>Done With SmartThings</h1>
        <div class="when"><div class="date" aria-hidden="true"><b>DEC</b><span>15</span></div>${line}</div></div>
        <p class="intro">After 15 December 2026, SmartThings only works in Home Assistant with its paid Developer Plan.
        This card moves your devices to Home Assistant’s own Zigbee, Z-Wave and Matter, and keeps their names, rooms,
        entity IDs, history and automations. <a href="${core.LINKS.notice}" target="_blank" rel="noopener">What SmartThings said</a></p>`;
    }

    _notice() {
      const n = this._s.notice;
      if (!n) return '';
      return `<div class="box ${n.kind}" tabindex="-1" data-focus="notice"><p>${esc(n.text)}</p></div>`;
    }

    _stepSnapshot() {
      const snap = this._s.data.snapshot;
      const busy = this._s.busy === 'snapshot';
      const out = [`<section class="step"><h2><span class="n${snap ? ' done' : ''}">1</span>Take a snapshot</h2>`];
      if (!snap) {
        const st = this._s.live.devices.filter((d) => core.isStDevice(d, core.stEntryIds(this._s.live))).length;
        if (!st) {
          out.push('<p>There are no SmartThings devices in this Home Assistant, so there’s nothing to move.</p>');
        } else {
          out.push(`<p>Save a record of your ${plural(st, 'SmartThings device')}: their names, rooms and labels, and the automations that use them.
            Nothing in Home Assistant changes. Do this before 15 December, while SmartThings still works.</p>`);
        }
        out.push(`<div class="buttons"><button class="primary" data-action="snapshot" ${busy || !st ? 'disabled' : ''}>${busy ? 'Taking the snapshot…' : 'Take a snapshot'}</button></div>`);
      } else {
        const autos = (snap.configs || []).length;
        out.push(`<p>Taken on ${esc(this._date(snap.taken, true))}: ${plural(snap.devices.length, 'device')}, ${plural(snap.entities.length, 'entity', 'entities')}
          and ${plural(autos, 'automation or script', 'automations and scripts')} that use them. It’s kept in your Home Assistant user profile.</p>`);
        if (snap.diagnostics !== 'saved') {
          out.push('<p class="note">SmartThings wasn’t working when this was taken, so the card couldn’t ask it how some devices connect. You can still move them: pick each one yourself.</p>');
        }
        out.push(`<div class="buttons"><button data-action="snapshot" ${busy ? 'disabled' : ''}>${busy ? 'Taking the snapshot…' : 'Take it again'}</button>
          <button data-action="download">Download a copy</button></div>
          <p class="note">Taking it again keeps the devices you’ve already removed from SmartThings.</p>`);
      }
      out.push(this._notice(), '</section>');
      return out.join('');
    }

    _stepMove() {
      const snap = this._s.data.snapshot;
      const out = ['<section class="step"><h2><span class="n">2</span>Move your devices</h2>'];
      if (!snap) {
        out.push('<p class="muted">Take the snapshot first.</p></section>');
        return out.join('');
      }
      if (this._tooOld) {
        out.push(`<div class="box warn"><p>Moving devices needs Home Assistant 2026.8 or later, and this is ${esc(this._hass.config.version)}.
          Update Home Assistant first. The snapshot works now, so take it before 15 December.</p></div>`);
      }
      out.push(`<p>Make a backup of Home Assistant first (Settings, then System, then Backups). Then move one device at a time:
        the card finds it in Home Assistant, shows you what will change, and only changes things when you say.</p>
        <div class="buttons"><button data-action="check">Check for new devices</button></div>`);
      const groups = this._groups();
      const live = this._s.live;
      const moves = this._s.data.moves;
      const byKind = new Map();
      for (const g of groups) {
        const k = g.device.kind || 'unknown';
        if (!byKind.has(k)) byKind.set(k, []);
        byKind.get(k).push({ g, st: core.statusOf(g, live, moves) });
      }
      for (const kind of core.KINDS) {
        const items = byKind.get(kind.id);
        if (!items || !items.length) continue;
        const moved = items.filter((i) => i.st.status === 'moved').length;
        const found = items.filter((i) => i.st.status === 'found').length;
        const tally = kind.moves
          ? [plural(items.length, 'device'), found ? `${found} ready to move` : '', moved ? `${moved} moved` : ''].filter(Boolean).join(', ')
          : plural(items.length, 'device');
        const open = this._s.open[kind.id] != null ? this._s.open[kind.id] : kind.moves;
        out.push(`<details class="kind" data-kind="${kind.id}" ${open ? 'open' : ''}><summary>${esc(kind.title)} <span class="tally">(${esc(tally)})</span></summary><div class="kind-body">`);
        out.push(`<ol class="how">${kind.how.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>`);
        if (kind.links.length) {
          out.push(`<div class="links">${kind.links.map(([text, key]) => `<a href="${core.LINKS[key]}" target="_blank" rel="noopener">${esc(text)}</a>`).join('')}</div>`);
        }
        out.push('<ul class="devices">');
        for (const { g, st } of items) out.push(this._deviceRow(kind, g, st));
        out.push('</ul></div></details>');
      }
      const scenes = core.stScenes(snap);
      if (scenes.length) {
        const open = Boolean(this._s.open.scenes);
        out.push(`<details class="kind" data-kind="scenes" ${open ? 'open' : ''}><summary>SmartThings scenes <span class="tally">(${plural(scenes.length, 'scene')})</span></summary><div class="kind-body">
          <p>These run in Samsung’s cloud, so they stop with SmartThings. Make them again as Home Assistant scenes once their devices are moved.</p>
          <div class="links"><a href="${core.LINKS.scene}" target="_blank" rel="noopener">About scenes in Home Assistant</a></div>
          <ul class="list">${scenes.map((e) => `<li>${esc(e.friendly_name && e.friendly_name !== e.entity_id ? e.friendly_name : e.original_name || e.entity_id)}</li>`).join('')}</ul></div></details>`);
      }
      out.push('</section>');
      return out.join('');
    }

    _deviceRow(kind, g, st) {
      const d = g.device;
      const area = d.area_id ? this._areaName(d.area_id) : '';
      const busy = Boolean(this._s.busy) || this._tooOld;
      const out = [`<li class="device"><div class="row"><span class="name" tabindex="-1" data-focus="dev-${esc(g.id)}">${esc(core.deviceName(d))}</span>`];
      if (area) out.push(`<span class="area">${esc(area)}</span>`);
      out.push('<span class="grow"></span>');
      const btn = (action, text, extra, cls) => `<button class="${cls || ''}" data-action="${action}" data-group="${esc(g.id)}" ${extra || ''} ${busy ? 'disabled' : ''}>${text}</button>`;
      if (st.status === 'moved' || st.status === 'stuck') {
        const m = st.move;
        out.push(st.status === 'moved'
          ? `<span class="status moved">Moved to ${esc(m.targetName)} on ${esc(this._date(m.at))}</span>`
          : '<span class="status stuck">The move stopped part way</span>');
        out.push(btn('undo', 'Undo', '', 'danger'));
      } else if (st.status === 'found') {
        out.push(`<span class="status found">Found: ${esc(core.deviceName(st.match.device))} (${esc(core.HOW_FOUND[st.match.how])})</span>`);
        out.push(btn('review', 'Review the move', `data-target="${esc(st.match.device.id)}" data-how="${esc(st.match.how)}"`, 'primary'));
        out.push(btn('pick', 'Pick a different one'));
      } else if (st.status === 'waiting') {
        out.push('<span class="status">Still in SmartThings</span>');
        out.push(btn('pick', 'Pick it myself'));
      } else if (st.status === 'gone') {
        out.push('<span class="status">Removed from SmartThings. Waiting for it in Home Assistant</span>');
        out.push(btn('pick', 'Pick it myself'));
      } else {
        out.push('<span class="status">Nothing to move</span>');
      }
      out.push('</div>');
      const brand = st.status === 'waiting' || st.status === 'gone' ? core.brandOf(d) : null;
      if (brand) {
        out.push(`<p class="note brand">${esc(brand.how)} <a href="${core.LINKS[brand.link[1]]}" target="_blank" rel="noopener">${esc(brand.link[0])}</a></p>`);
      }
      if (this._s.result && this._s.result.groupId === g.id) out.push(this._resultBox());
      if (this._s.pick === g.id) out.push(this._pickPanel(g));
      if (this._s.review && this._s.review.groupId === g.id) out.push(this._reviewPanel(g));
      out.push('</li>');
      return out.join('');
    }

    _pickPanel(g) {
      const list = core.candidates(this._s.live, this._s.data.moves);
      const out = ['<div class="panel">'];
      out.push(`<h3 tabindex="-1" data-focus="pick">Which device is “${esc(core.deviceName(g.device))}” now?</h3>`);
      if (!list.length) {
        out.push('<p>There are no other devices in Home Assistant yet. Add it with its new integration first.</p>');
      } else {
        out.push('<p class="note">Newest first. Only devices that aren’t from SmartThings are listed.</p>');
        out.push(`<p><select data-pick aria-label="Device">${list.map((d) => {
          const via = this._integration(d);
          return `<option value="${esc(d.id)}">${esc(core.deviceName(d))}${via ? ` (${esc(via)})` : ''}</option>`;
        }).join('')}</select></p>`);
      }
      out.push(`<div class="buttons">${list.length ? `<button class="primary" data-action="pick-go" data-group="${esc(g.id)}">Review the move</button>` : ''}
        <button data-action="cancel" data-group="${esc(g.id)}">Cancel</button></div></div>`);
      return out.join('');
    }

    _entityLabel(e) {
      const name = e.friendly_name || e.name || e.original_name;
      return name && name !== e.entity_id ? name : '';
    }

    _reviewPanel(g) {
      const r = this._s.review;
      const out = ['<div class="panel">'];
      if (r.loading) return '<div class="panel"><p>Reading what would change…</p></div>';
      const target = r.gathered ? r.gathered.target : this._deviceById(r.targetId);
      out.push(`<h3 tabindex="-1" data-focus="review">Move “${esc(core.deviceName(g.device))}” to “${esc(core.deviceName(target))}”</h3>`);
      if (r.error) {
        out.push(`<div class="box stop"><p>${esc(r.error)}</p></div><div class="buttons"><button data-action="cancel" data-group="${esc(g.id)}">Close</button></div></div>`);
        return out.join('');
      }
      const via = this._integration(target);
      out.push(`<p class="note">${esc(core.HOW_FOUND[r.how] || 'Found')}${via ? `. It’s on ${esc(via)}.` : '.'}</p>`);
      const plan = r.plan;
      const moving = this._s.busy === 'moving';
      if (r.progress) {
        out.push(`<ol class="progress">${r.progress.map((p) => `<li class="${p.status}">${esc(p.label)}</li>`).join('')}</ol></div>`);
        return out.join('');
      }
      out.push('<table><thead><tr><th>SmartThings entity</th><th>Takes over from it</th></tr></thead><tbody>');
      for (const o of r.olds) {
        const choices = r.gathered.news.filter((n) => n.domain === o.domain);
        const chosen = r.pairs[o.id] || '';
        out.push(`<tr><td class="old"><code>${esc(o.entity_id)}</code>${this._entityLabel(o) ? `<small>${esc(this._entityLabel(o))}</small>` : ''}</td><td>`);
        out.push(`<select data-pair="${esc(o.id)}" data-focus="pair-${esc(o.id)}" aria-label="What takes over ${esc(o.entity_id)}" ${moving ? 'disabled' : ''}>`);
        out.push(`<option value="" ${chosen ? '' : 'selected'}>Don’t move it</option>`);
        for (const n of choices) {
          const label = this._entityLabel(n);
          out.push(`<option value="${esc(n.id)}" ${n.id === chosen ? 'selected' : ''}>${esc(n.entity_id)}${label ? ` (${esc(label)})` : ''}${n.disabled_by ? ', turned off now' : ''}</option>`);
        }
        out.push('</select></td></tr>');
      }
      out.push('</tbody></table>');
      if (plan.blockers.length) {
        out.push(`<div class="box stop"><p><strong>It can’t move yet</strong></p><ul class="list">${plan.blockers.map((b) => `<li>${esc(b)}</li>`).join('')}</ul></div>`);
      }
      if (plan.ok) {
        const lines = [];
        lines.push(`The new device gets the name “${esc(g.device.name_by_user || g.device.name)}”${g.device.area_id ? ` and the room ${esc(this._areaName(g.device.area_id))}` : ''}.`);
        lines.push(`${plural(plan.moved.length, 'entity takes', 'entities take')} over ${plan.moved.length === 1 ? 'its' : 'their'} SmartThings entity ID, so history, dashboards and automations carry on.`);
        if (plan.removals.length) lines.push(`The old SmartThings ${plan.removals.length === 1 ? 'entity is' : 'entities are'} removed first: ${plan.removals.map((x) => `<code>${esc(x)}</code>`).join(', ')}.`);
        if (plan.updates.length) lines.push(`${plural(plan.updates.length, 'automation or script points', 'automations and scripts point')} at the device itself, so ${plan.updates.length === 1 ? 'it is' : 'they are'} pointed at the new one: ${plan.updates.map((u) => `“${esc(u.name)}”`).join(', ')}.`);
        out.push(`<div class="box good"><p><strong>What changes</strong></p><ul class="list">${lines.map((l) => `<li>${l}</li>`).join('')}</ul></div>`);
      }
      const notes = [];
      if (plan.unmatched.length) notes.push(`Not moved, because nothing on the new device matches: ${plan.unmatched.map((x) => `<code>${esc(x)}</code>`).join(', ')}.`);
      for (const b of plan.breaks) notes.push(`“${esc(b.name)}” uses ${b.lost.map((x) => `<code>${esc(x)}</code>`).join(', ')}, which won’t move. Change it after the move.`);
      if (plan.handEdits.length) notes.push(`These are written in YAML, so the card can’t change them. If they use the device itself, point them at the new one: ${plan.handEdits.map((n) => `“${esc(n)}”`).join(', ')}.`);
      for (const w of plan.waiting) {
        notes.push(w.waitingFor.length
          ? `“${esc(w.name)}” also uses ${w.waitingFor.map((n) => `“${esc(n)}”`).join(' and ')}, which ${w.waitingFor.length === 1 ? 'isn’t' : 'aren’t'} moved yet. The card updates it when you move ${w.waitingFor.length === 1 ? 'that one' : 'them'}.`
          : `“${esc(w.name)}” uses an entity that won’t move, so Home Assistant won’t let the card save it. Change it by hand after the move.`);
      }
      for (const w of plan.warnings) notes.push(esc(w));
      if (notes.length) out.push(`<div class="box warn"><p><strong>Check after the move</strong></p><ul class="list">${notes.map((n) => `<li>${n}</li>`).join('')}</ul></div>`);
      out.push(`<div class="buttons"><button class="primary" data-action="move" ${plan.ok && !moving ? '' : 'disabled'}>${moving ? 'Moving…' : 'Move it'}</button>
        <button data-action="cancel" data-group="${esc(g.id)}" ${moving ? 'disabled' : ''}>Cancel</button></div>
        <p class="note">You can undo the move afterwards.</p></div>`);
      return out.join('');
    }

    _resultBox() {
      const r = this._s.result;
      let html;
      if (r.undo) {
        html = r.ok
          ? '<div class="box good" tabindex="-1" data-focus="result"><p>Undone. The new device has its own names again. Removed SmartThings entities don’t come back.</p>'
          : `<div class="box stop" tabindex="-1" data-focus="result"><p>Undo stopped at “${esc(r.failed.label)}”: ${esc(r.failed.error)}. Try Undo again, or change it by hand.</p>`;
      } else if (r.ok) {
        html = `<div class="box good" tabindex="-1" data-focus="result"><p>Moved to “${esc(r.target)}”. ${plural(r.moved, 'entity', 'entities')} carried on under the same name${r.updates ? `, and ${plural(r.updates, 'automation or script', 'automations and scripts')} now point at it` : ''}.</p>`;
      } else {
        html = `<div class="box stop" tabindex="-1" data-focus="result"><p>The move stopped at “${esc(r.failed.label)}”: ${esc(r.failed.error)}.
          The steps before it were done. Undo puts them back.</p>`;
      }
      if (r.skipped && r.skipped.length) {
        html += `<p>Home Assistant wouldn’t take the changes to ${r.skipped.map((x) => `“${esc(x.name)}” (${esc(x.error)})`).join(', ')}.
          Open ${r.skipped.length === 1 ? 'it' : 'them'} and point ${r.skipped.length === 1 ? 'it' : 'them'} at the new device.</p>`;
      }
      if (r.saveError) html += `<p>The card couldn’t save its record of this move (${esc(r.saveError)}).</p>`;
      return html + `<div class="buttons"><button data-action="dismiss">OK</button></div></div>`;
    }

    _stepFinish() {
      const snap = this._s.data.snapshot;
      const out = ['<section class="step"><h2><span class="n">3</span>Finish</h2>'];
      if (snap) {
        const groups = this._groups();
        const movable = groups.filter((g) => core.kind(g.device.kind).moves);
        const moved = movable.filter((g) => core.statusOf(g, this._s.live, this._s.data.moves).status === 'moved').length;
        out.push(`<p><strong>${moved} of ${movable.length}</strong> devices moved.</p>`);
      }
      out.push(`<p>When every device you want is moved, delete the SmartThings integration (Settings, then Devices &amp; services).
        Download a copy of the snapshot first, so you keep a record of how things were.</p></section>`);
      return out.join('');
    }

    _footer() {
      return `<footer><span>Done With SmartThings ${core.VERSION}, a free tool by Lifeboat Labs. Not made by Samsung or Home Assistant.</span>
        <a href="${core.REPO}#readme" target="_blank" rel="noopener">How it works</a>
        <a href="${core.LINKS.issues}" target="_blank" rel="noopener">Report a problem</a></footer>`;
    }
  }

  if (!customElements.get('done-with-smartthings-card')) customElements.define('done-with-smartthings-card', DoneWithSmartThingsCard);
  window.customCards = window.customCards || [];
  if (!window.customCards.some((c) => c.type === 'done-with-smartthings-card')) {
    window.customCards.push({
      type: 'done-with-smartthings-card',
      name: 'Done With SmartThings',
      description: 'Move SmartThings devices to Home Assistant’s own Zigbee, Z-Wave and Matter, keeping names, rooms, entity IDs, history and automations.',
      documentationURL: core.REPO,
    });
  }
  window.DoneWithSmartThings = core;
})();
