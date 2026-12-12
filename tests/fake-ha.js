// A pretend Home Assistant for the tests: the device and entity lists, config entries, states,
// automations, per-user storage and the recorder's rule for history when an entity is renamed.
// It follows Home Assistant's own code (homeassistant/components/config, recorder, search).
(function (root) {
  'use strict';

  const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));
  const fail = (code, message) => Promise.reject({ code, message });
  const restFail = (status, message) => Promise.reject({ status_code: status, body: { message } });

  class FakeHA {
    constructor() {
      this.seed = 7;
      this.devices = [];
      this.entities = [];
      this.entries = [];
      this.states = {};
      this.areas = [];
      this.labels = [];
      this.configs = { automation: {}, script: {}, scene: {} };
      this.userData = {};
      this.diagnostics = {};
      this.history = {};
      this.warnings = [];
      this.calls = [];
      this.listeners = [];
      this.clock = 1764000000;
    }

    // Home Assistant's ids are 32 random hex characters (mulberry32, so tests repeat exactly).
    newId() {
      let out = '';
      while (out.length < 32) {
        let t = (this.seed = (this.seed + 0x6d2b79f5) | 0);
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        out += ((t ^ (t >>> 14)) >>> 0).toString(16).padStart(8, '0');
      }
      return out;
    }

    tick() { this.clock += 60; return this.clock; }

    fire(type, data) { for (const l of this.listeners) if (l.type === type) l.cb({ event_type: type, data }); }

    addArea(area_id, name) { this.areas.push({ area_id, name }); return area_id; }
    addLabel(label_id, name) { this.labels.push({ label_id, name }); return label_id; }

    addEntry(domain, title, state = 'loaded') {
      const entry = { entry_id: this.newId(), domain, title, state, source: 'user', supports_unload: true };
      this.entries.push(entry);
      return entry;
    }

    addDevice(entry, fields) {
      const device = Object.assign({
        id: this.newId(), config_entries: [entry.entry_id], primary_config_entry: entry.entry_id,
        connections: [], identifiers: [], manufacturer: null, model: null, model_id: null, name: null,
        name_by_user: null, area_id: null, labels: [], disabled_by: null, entry_type: null,
        hw_version: null, sw_version: null, serial_number: null, via_device_id: null,
        created_at: this.tick(), modified_at: this.clock,
      }, clone(fields));
      this.devices.push(device);
      this.fire('device_registry_updated', { action: 'create', device_id: device.id });
      return device;
    }

    // fields: entity_id, platform, original_name, device_class, unit, state_class, state, entity_category,
    // name, icon, area_id, labels, disabled_by, hidden_by, options, translation_key, unique_id
    addEntity(entry, device, fields) {
      const f = clone(fields);
      const e = {
        id: this.newId(), entity_id: f.entity_id, platform: f.platform || entry.domain,
        config_entry_id: entry.entry_id, config_subentry_id: null, device_id: device ? device.id : null,
        unique_id: f.unique_id || this.newId(), name: f.name != null ? f.name : null, icon: f.icon || null,
        area_id: f.area_id || null, labels: f.labels || [], disabled_by: f.disabled_by || null,
        hidden_by: f.hidden_by || null, entity_category: f.entity_category || null,
        original_name: f.original_name != null ? f.original_name : null, translation_key: f.translation_key || null,
        has_entity_name: true, options: f.options || {}, categories: {},
        created_at: this.tick(), modified_at: this.clock,
        // extended fields
        aliases: f.aliases || [], device_class: null, original_device_class: f.device_class || null,
        capabilities: f.state_class ? { state_class: f.state_class } : null, original_icon: null,
        unit_of_measurement: f.unit || null,
      };
      this.entities.push(e);
      if (!e.disabled_by && f.state !== undefined) this.writeState(e, f.state, f);
      return e;
    }

    writeState(e, value, f) {
      const attributes = { friendly_name: f && f.friendly_name ? f.friendly_name : e.entity_id };
      const dc = e.device_class || e.original_device_class;
      if (dc) attributes.device_class = dc;
      if (e.unit_of_measurement) attributes.unit_of_measurement = e.unit_of_measurement;
      if (e.capabilities && e.capabilities.state_class) attributes.state_class = e.capabilities.state_class;
      if (f && f.attributes) Object.assign(attributes, f.attributes);
      this.states[e.entity_id] = { entity_id: e.entity_id, state: value, attributes, last_changed: '', last_updated: '', context: {} };
      this.record(e.entity_id, value);
    }

    record(entityId, value) { (this.history[entityId] = this.history[entityId] || []).push(value); }

    addAutomation(id, alias, config) {
      const entityId = 'automation.' + alias.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      this.configs.automation[id] = clone(Object.assign({ id, alias }, config));
      this.states[entityId] = { entity_id: entityId, state: 'on', attributes: { id, friendly_name: alias } };
      return entityId;
    }

    // An automation written in YAML: Home Assistant runs it, but it can't be edited from the UI.
    addYamlAutomation(alias, config) {
      const entityId = 'automation.' + alias.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      this.yaml = this.yaml || {};
      this.yaml[entityId] = clone(config);
      this.states[entityId] = { entity_id: entityId, state: 'on', attributes: { friendly_name: alias } };
      return entityId;
    }

    addScript(key, alias, config) {
      const entityId = 'script.' + key;
      this.configs.script[key] = clone(Object.assign({ alias }, config));
      this.states[entityId] = { entity_id: entityId, state: 'off', attributes: { friendly_name: alias } };
      const entry = this.entries.find((e) => e.domain === 'script') || this.addEntry('script', 'Scripts');
      this.entities.push({ id: this.newId(), entity_id: entityId, platform: 'script', unique_id: key, config_entry_id: null, device_id: null, labels: [], options: {} });
      return entityId;
    }

    // ---------- what SmartThings and the user do ----------

    // SmartThings tells Home Assistant a device was deleted: Home Assistant removes it and its entities.
    removeDevice(deviceId) {
      this.devices = this.devices.filter((d) => d.id !== deviceId);
      for (const e of this.entities.filter((x) => x.device_id === deviceId)) {
        delete this.states[e.entity_id];
      }
      this.entities = this.entities.filter((e) => e.device_id !== deviceId);
      this.fire('device_registry_updated', { action: 'remove', device_id: deviceId });
    }

    // After 15 December: the integration can't log in, so its entities are restored as unavailable.
    stopIntegration(domain) {
      for (const entry of this.entries.filter((e) => e.domain === domain)) {
        entry.state = 'setup_error';
        for (const e of this.entities.filter((x) => x.config_entry_id === entry.entry_id)) {
          if (e.disabled_by) continue;
          const old = this.states[e.entity_id];
          const attributes = Object.assign({}, old ? old.attributes : {}, { restored: true, supported_features: 0 });
          this.states[e.entity_id] = { entity_id: e.entity_id, state: 'unavailable', attributes };
        }
      }
    }

    // ---------- the websocket API ----------

    partial(e) {
      const keys = ['area_id', 'categories', 'config_entry_id', 'config_subentry_id', 'created_at', 'device_id', 'disabled_by',
        'entity_category', 'entity_id', 'hidden_by', 'icon', 'id', 'labels', 'modified_at', 'name', 'options',
        'original_name', 'platform', 'translation_key', 'unique_id'];
      const out = {};
      for (const k of keys) out[k] = e[k] === undefined ? null : clone(e[k]);
      out.labels = out.labels || [];
      out.options = out.options || {};
      return out;
    }

    extended(e) {
      return Object.assign(this.partial(e), {
        aliases: clone(e.aliases || []), capabilities: clone(e.capabilities || null),
        device_class: e.device_class || null, original_device_class: e.original_device_class || null,
        original_icon: e.original_icon || null,
      });
    }

    taken(entityId) {
      return this.entities.some((e) => e.entity_id === entityId) || Boolean(this.states[entityId]);
    }

    mentions(config, device) {
      const text = JSON.stringify(config);
      if (text.includes(device.id)) return true;
      return this.entities.filter((e) => e.device_id === device.id).some((e) => text.includes(e.id) || text.includes('"' + e.entity_id + '"'));
    }

    ws(msg) {
      this.calls.push(clone(msg));
      const m = clone(msg);
      switch (m.type) {
        case 'config/device_registry/list': return Promise.resolve(clone(this.devices));
        case 'config/entity_registry/list': return Promise.resolve(this.entities.map((e) => this.partial(e)));
        case 'config/entity_registry/get_entries': {
          const out = {};
          for (const id of m.entity_ids) {
            const e = this.entities.find((x) => x.entity_id === id);
            out[id] = e ? this.extended(e) : null;
          }
          return Promise.resolve(out);
        }
        case 'config_entries/get':
          return Promise.resolve(clone(this.entries.filter((e) => !m.domain || e.domain === m.domain)));
        case 'config/area_registry/list': return Promise.resolve(clone(this.areas));
        case 'config/label_registry/list': return Promise.resolve(clone(this.labels));
        case 'search/related': {
          const out = {};
          const device = this.devices.find((d) => d.id === m.item_id);
          if (m.item_type !== 'device' || !device) return Promise.resolve(out);
          const add = (kind, id) => { (out[kind] = out[kind] || []).includes(id) || out[kind].push(id); };
          for (const e of this.entities.filter((x) => x.device_id === device.id)) add('entity', e.entity_id);
          for (const [entityId, st] of Object.entries(this.states)) {
            const kind = entityId.split('.')[0];
            if (kind === 'automation') {
              const config = st.attributes.id != null ? this.configs.automation[st.attributes.id] : (this.yaml || {})[entityId];
              if (config && this.mentions(config, device)) add('automation', entityId);
            } else if (kind === 'script') {
              const config = this.configs.script[entityId.slice(7)];
              if (config && this.mentions(config, device)) add('script', entityId);
            }
          }
          return Promise.resolve(out);
        }
        case 'config/entity_registry/update': {
          const e = this.entities.find((x) => x.entity_id === m.entity_id);
          if (!e) return fail('not_found', 'Entity not found');
          if (m.new_entity_id && m.new_entity_id !== e.entity_id) {
            if (m.new_entity_id.split('.')[0] !== e.entity_id.split('.')[0]) return fail('invalid_info', 'New entity ID should be same domain');
            if (this.taken(m.new_entity_id)) return fail('invalid_info', 'Entity with this ID is already registered');
            const old = e.entity_id;
            e.entity_id = m.new_entity_id;
            if (this.states[old]) { this.states[e.entity_id] = Object.assign(this.states[old], { entity_id: e.entity_id }); delete this.states[old]; }
            // The recorder moves history to the new name, unless the new name already has history.
            if (this.history[e.entity_id]) this.warnings.push(`Cannot migrate history for entity_id \`${old}\` to \`${e.entity_id}\` because the new entity_id is already in use`);
            else if (this.history[old]) { this.history[e.entity_id] = this.history[old]; delete this.history[old]; }
          }
          for (const k of ['name', 'icon', 'area_id', 'hidden_by', 'device_class']) if (k in m) e[k] = m[k];
          if ('aliases' in m) e.aliases = m.aliases.filter((a) => a === null || String(a).trim()).map((a) => (a === null ? null : String(a).trim()));
          if ('labels' in m) e.labels = m.labels.filter((l) => this.labels.some((x) => x.label_id === l));
          const enabling = 'disabled_by' in m && e.disabled_by && m.disabled_by === null;
          if ('disabled_by' in m) e.disabled_by = m.disabled_by;
          if (m.options_domain) e.options = Object.assign({}, e.options, { [m.options_domain]: m.options });
          if ('disabled_by' in m && m.disabled_by) delete this.states[e.entity_id];
          e.modified_at = this.tick();
          const result = { entity_entry: this.extended(e) };
          if (enabling) result.reload_delay = 30;
          this.fire('entity_registry_updated', { action: 'update', entity_id: e.entity_id });
          return Promise.resolve(result);
        }
        case 'config/entity_registry/remove': {
          const e = this.entities.find((x) => x.entity_id === m.entity_id);
          if (!e) return fail('not_found', 'Entity not found');
          this.entities = this.entities.filter((x) => x !== e);
          delete this.states[e.entity_id];
          this.fire('entity_registry_updated', { action: 'remove', entity_id: e.entity_id });
          return Promise.resolve(null);
        }
        case 'config/device_registry/update': {
          const d = this.devices.find((x) => x.id === m.device_id);
          if (!d) return fail('not_found', 'Device not found');
          for (const k of ['name_by_user', 'area_id', 'disabled_by']) if (k in m) d[k] = m[k];
          if ('labels' in m) d.labels = m.labels.filter((l) => this.labels.some((x) => x.label_id === l));
          d.modified_at = this.tick();
          this.fire('device_registry_updated', { action: 'update', device_id: d.id });
          return Promise.resolve(clone(d));
        }
        case 'homeassistant/expose_entity': {
          for (const id of m.entity_ids) {
            const e = this.entities.find((x) => x.entity_id === id);
            if (!e) return fail('not_found', `Unknown entity ${id}`);
            for (const a of m.assistants) e.options = Object.assign({}, e.options, { [a]: Object.assign({}, e.options[a], { should_expose: m.should_expose }) });
          }
          return Promise.resolve(null);
        }
        case 'automation/config':
        case 'script/config': {
          const kind = m.type.split('/')[0];
          const st = this.states[m.entity_id];
          if (!st) return fail('not_found', 'Entity not found');
          const config = kind === 'automation'
            ? (st.attributes.id != null ? this.configs.automation[st.attributes.id] : (this.yaml || {})[m.entity_id])
            : this.configs.script[m.entity_id.slice(7)];
          return config ? Promise.resolve({ config: clone(config) }) : fail('not_found', 'Entity not found');
        }
        case 'frontend/get_user_data':
          return Promise.resolve({ value: m.key in this.userData ? clone(this.userData[m.key]) : null });
        case 'frontend/set_user_data':
          this.userData[m.key] = clone(m.value);
          return Promise.resolve(null);
        default:
          return fail('unknown_command', 'Unknown command.');
      }
    }

    rest(method, path, body) {
      this.calls.push({ rest: method, path, body: clone(body) });
      let m = /^diagnostics\/config_entry\/(\w+)$/.exec(path);
      if (m && method === 'GET') {
        const entry = this.entries.find((e) => e.entry_id === m[1]);
        if (!entry || entry.state !== 'loaded' || !this.diagnostics[entry.entry_id]) return restFail(404, 'Not found');
        return Promise.resolve({ home_assistant: {}, data: clone(this.diagnostics[entry.entry_id]) });
      }
      m = /^config\/(automation|script|scene)\/config\/(.+)$/.exec(path);
      if (m) {
        const id = decodeURIComponent(m[2]);
        const store = this.configs[m[1]];
        if (method === 'GET') return id in store ? Promise.resolve(clone(store[id])) : restFail(404, 'Resource not found');
        if (method === 'POST') {
          if (!body || typeof body !== 'object') return restFail(400, 'Message malformed');
          store[id] = clone(body);
          return Promise.resolve({ result: 'ok' });
        }
      }
      return restFail(404, 'Not found');
    }

    api() {
      return {
        ws: (msg) => this.ws(msg),
        rest: (method, path, body) => this.rest(method, path, body),
        states: () => this.states,
      };
    }

    // What the dashboard gives a card: enough of Home Assistant's hass object.
    hass() {
      const self = this;
      return {
        get states() { return self.states; },
        user: { id: 'u1', name: 'Sam', is_admin: true },
        config: { version: '2026.11.3' },
        language: 'en',
        locale: { language: 'en' },
        callWS: (msg) => self.ws(msg),
        callApi: (method, path, body) => self.rest(method, path, body),
        connection: {
          subscribeEvents(cb, type) {
            const l = { cb, type };
            self.listeners.push(l);
            return Promise.resolve(() => { self.listeners = self.listeners.filter((x) => x !== l); });
          },
        },
      };
    }
  }

  // A home with SmartThings devices of every kind, and a Zigbee, Z-Wave and Matter setup ready.
  function scenario() {
    const ha = new FakeHA();
    ha.addArea('hallway', 'Hallway');
    ha.addArea('kitchen', 'Kitchen');
    ha.addArea('living_room', 'Living room');
    ha.addArea('office', 'Office');
    ha.addLabel('energy', 'Energy');
    ha.addLabel('security', 'Security');
    const st = ha.addEntry('smartthings', 'Home');
    const ids = {};
    const stDevice = (key, fields) => {
      const stId = `${key}-0000-4000-8000-${String(Object.keys(ids).length).padStart(12, '0')}`;
      const d = ha.addDevice(st, Object.assign({ identifiers: [['smartthings', stId]] }, fields));
      ids[key] = { device: d, stId };
      return d;
    };
    const ent = (device, fields) => ha.addEntity(st, device, Object.assign({ platform: 'smartthings' }, fields));

    const hub = stDevice('hub', { name: 'SmartThings Hub', model: 'V3_HUB', sw_version: '000.055.00012',
      connections: [['mac', 'd0:52:a8:11:22:33'], ['zigbee', '28:6d:97:00:01:02:03:04']] });

    const motion = stDevice('motion', { name: 'Hallway motion', area_id: 'hallway', manufacturer: 'LUMI',
      connections: [['zigbee', '00:15:8d:00:01:aa:bb:cc']] });
    ent(motion, { entity_id: 'binary_sensor.hallway_motion', original_name: 'Motion', device_class: 'motion', state: 'off' });
    ent(motion, { entity_id: 'sensor.hallway_motion_battery', original_name: 'Battery', device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', state: '87' });
    ent(motion, { entity_id: 'sensor.hallway_motion_temperature', original_name: 'Temperature', device_class: 'temperature', unit: '°C', state_class: 'measurement', state: '19.5' });

    const kettle = stDevice('kettle', { name: 'Kettle plug', area_id: 'kitchen', labels: ['energy'], manufacturer: 'SONOFF',
      connections: [['zigbee', '00:12:4b:00:22:33:44:55']] });
    ent(kettle, { entity_id: 'switch.kettle', original_name: null, icon: 'mdi:kettle', state: 'off',
      options: { 'cloud.alexa': { should_expose: true }, conversation: { should_expose: true } }, aliases: ['Kettle', null] });
    ent(kettle, { entity_id: 'sensor.kettle_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' });
    ent(kettle, { entity_id: 'sensor.kettle_energy', original_name: 'Energy', device_class: 'energy', unit: 'kWh', state_class: 'total_increasing', state: '12.4', labels: ['energy'] });

    const lock = stDevice('lock', { name: 'Front door', area_id: 'hallway', labels: ['security'] });
    ent(lock, { entity_id: 'lock.front_door', original_name: null, state: 'locked' });
    ent(lock, { entity_id: 'sensor.front_door_battery', original_name: 'Battery', device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', state: '64' });

    const lamp = stDevice('lamp', { name: 'Desk lamp', area_id: 'office', serial_number: 'NL-SN-0042', hw_version: '1', sw_version: '2.1' });
    ent(lamp, { entity_id: 'light.desk_lamp', original_name: null, state: 'on' });

    const tv = stDevice('tv', { name: 'Living room TV', area_id: 'living_room', manufacturer: 'Samsung Electronics', model: 'QE55Q80C', model_id: 'TV2023', connections: [['mac', '64:1c:ae:aa:bb:cc']] });
    ent(tv, { entity_id: 'media_player.living_room_tv', original_name: null, state: 'off' });

    const washer = stDevice('washer', { name: 'Washer', manufacturer: 'Samsung Electronics', model: 'WW90T', model_id: 'WW90T554DAW' });
    ent(washer, { entity_id: 'sensor.washer_job_state', original_name: 'Job state', state: 'none' });

    const button = stDevice('button', { name: 'Bedside button', area_id: 'office', connections: [['zigbee', '00:15:8d:00:09:88:77:66']] });
    ent(button, { entity_id: 'event.bedside_button', original_name: 'Button', device_class: 'button', state: 'unknown' });
    ent(button, { entity_id: 'sensor.bedside_button_battery', original_name: 'Battery', device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', state: '90' });

    const virtual = stDevice('virtual', { name: 'Guest mode' });
    ent(virtual, { entity_id: 'switch.guest_mode', original_name: null, state: 'off' });

    ha.addEntity(st, null, { entity_id: 'scene.good_night', platform: 'smartthings', original_name: 'Good night', state: 'unknown' });

    ha.diagnostics[st.entry_id] = { devices: { items: [
      { deviceId: ids.hub.stId, type: 'HUB', label: 'SmartThings Hub' },
      { deviceId: ids.motion.stId, type: 'ZIGBEE', zigbee: { eui: '00158D0001AABBCC', networkId: '1A2B' }, deviceManufacturerCode: 'LUMI' },
      { deviceId: ids.kettle.stId, type: 'ZIGBEE', zigbee: { eui: '00124B0022334455' } },
      { deviceId: ids.lock.stId, type: 'ZWAVE', zwave: { networkId: '0A', manufacturerId: 297, productType: 32769, productId: 1 } },
      { deviceId: ids.lamp.stId, type: 'MATTER', matter: { vendorId: 4107 } },
      { deviceId: ids.tv.stId, type: 'OCF', ocf: { ocfDeviceType: 'oic.d.tv', manufacturerName: 'Samsung Electronics' } },
      { deviceId: ids.washer.stId, type: 'OCF', ocf: { ocfDeviceType: 'oic.d.washer' } },
      { deviceId: ids.button.stId, type: 'ZIGBEE', zigbee: { eui: '00158D0009887766' } },
      { deviceId: ids.virtual.stId, type: 'VIRTUAL' },
    ] } };

    const uuid = (entityId) => ha.entities.find((e) => e.entity_id === entityId).id;
    ha.addAutomation('1700000000001', 'Hall light at night', {
      triggers: [{ trigger: 'state', entity_id: 'binary_sensor.hallway_motion', to: 'on' }],
      actions: [{ action: 'light.turn_on', target: { entity_id: 'light.desk_lamp' } }],
    });
    ha.addAutomation('1700000000002', 'Kettle off when boiled', {
      triggers: [{ trigger: 'device', device_id: kettle.id, entity_id: uuid('sensor.kettle_power'), domain: 'sensor', type: 'power', below: 5, for: { minutes: 1 } }],
      conditions: [{ condition: 'device', device_id: kettle.id, entity_id: uuid('switch.kettle'), domain: 'switch', type: 'is_on' }],
      actions: [{ device_id: kettle.id, entity_id: uuid('switch.kettle'), domain: 'switch', type: 'turn_off' },
        { action: 'notify.notify', data: { message: "{{ device_attr('" + kettle.id + "', 'name') }} is off" } }],
    });
    ha.addAutomation('1700000000003', 'Button toggles lamp', {
      triggers: [{ trigger: 'state', entity_id: 'event.bedside_button' }],
      actions: [{ action: 'light.toggle', target: { entity_id: 'light.desk_lamp' } }],
    });
    ha.addYamlAutomation('Lock at night', {
      triggers: [{ trigger: 'time', at: '23:00' }],
      actions: [{ device_id: lock.id, entity_id: uuid('lock.front_door'), domain: 'lock', type: 'lock' }],
    });
    ha.addYamlAutomation('Porch light with the door', {
      triggers: [{ trigger: 'state', entity_id: 'lock.front_door', to: 'unlocked' }],
      actions: [{ action: 'light.turn_on', target: { entity_id: 'light.desk_lamp' } }],
    });
    ha.addScript('leaving_home', 'Leaving home', {
      sequence: [{ action: 'lock.lock', target: { device_id: lock.id } }, { action: 'switch.turn_off', target: { entity_id: 'switch.kettle' } }],
    });

    // Home Assistant's own radios, ready for the devices to arrive.
    const zha = ha.addEntry('zha', 'Home Assistant Connect ZBT-2');
    ha.addDevice(zha, { name: 'ZBT-2 coordinator', manufacturer: 'Nabu Casa', model: 'ZBT-2', connections: [['zigbee', '0c:4e:a0:ff:fe:00:11:22']] });
    const mqtt = ha.addEntry('mqtt', 'Mosquitto broker');
    const zwave = ha.addEntry('zwave_js', 'Z-Wave JS');
    const matter = ha.addEntry('matter', 'Matter');
    const samsungtv = ha.addEntry('samsungtv', 'Samsung TV');
    return { ha, st, ids, zha, mqtt, zwave, matter, samsungtv, uuid };
  }

  // A device arriving on a local integration, as that integration would add it.
  function pair(ha, entry, device, entities) {
    const d = ha.addDevice(entry, device);
    const out = (entities || []).map((f) => ha.addEntity(entry, d, f));
    return { device: d, entities: out };
  }

  // A Samsung appliance added with LocalThings (github.com/mbillow/localthings, 0.40), as its own code
  // adds it: one config entry per appliance titled "Samsung <Type> (<IP address>)" (config_flow.py),
  // and a device keyed on the appliance's own device ID, with its Wi-Fi MAC address when the
  // appliance reports one, named "Samsung <Type> (<model>)" (coordinator.py, registry/identity.py).
  function localThings(ha, { id, type, model, host, mac }, entities) {
    const kind = type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const entry = ha.addEntry('localthings', `Samsung ${kind} (${host})`);
    return pair(ha, entry, {
      name: model ? `Samsung ${kind} (${model})` : `Samsung ${kind}`, manufacturer: 'Samsung', model: model || null,
      identifiers: [['localthings', id]], connections: mac ? [['mac', mac]] : [],
    }, entities);
  }

  // A Genie Aladdin Connect garage door that reaches SmartThings through Genie's cloud, as
  // Home Assistant's SmartThings integration adds it: maker and model from the device's details in
  // SmartThings (smartthings/__init__.py), a "door" cover for doorControl (cover.py) and a battery
  // sensor for battery (sensor.py, no state class). Which maker name SmartThings gives isn't
  // documented; the card looks for "Aladdin" or "Genie" in either.
  function aladdinDoor(s, { key = 'garage', name = 'Garage door', area_id = null, manufacturer = 'Genie', model = 'Aladdin Connect' } = {}) {
    const n = s.ha.devices.length;
    const stId = `${key}-0000-4000-8000-${String(100 + n).padStart(12, '0')}`;
    const device = s.ha.addDevice(s.st, { identifiers: [['smartthings', stId]], name, area_id, manufacturer, model });
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    const cover = s.ha.addEntity(s.st, device, { entity_id: `cover.${slug}`, platform: 'smartthings', original_name: null, device_class: 'door', state: 'closed' });
    const battery = s.ha.addEntity(s.st, device, { entity_id: `sensor.${slug}_battery`, platform: 'smartthings', original_name: 'Battery', device_class: 'battery', unit: '%', entity_category: 'diagnostic', state: '80' });
    s.ha.diagnostics[s.st.entry_id].devices.items.push({ deviceId: stId, type: 'VIPER', viper: { manufacturerName: manufacturer, modelName: model } });
    return { device, stId, cover, battery };
  }

  // Home Assistant's own Aladdin Connect integration, as its code adds it: one entry titled
  // "Aladdin Connect" (config_flow.py), one device per door keyed "<device id>-<door number>"
  // (genie_partner_sdk's GarageDoor.unique_id), maker "Aladdin Connect", named after the door
  // (entity.py); a "garage" cover (cover.py) and a battery sensor that starts turned off (sensor.py).
  function aladdinConnect(ha, doors) {
    const entry = ha.addEntry('aladdin_connect', 'Aladdin Connect');
    return doors.map(({ deviceId, doorNumber = 1, name, cover, battery }) => {
      const doorId = `${deviceId}-${doorNumber}`;
      return pair(ha, entry, { name, manufacturer: 'Aladdin Connect', identifiers: [['aladdin_connect', doorId]] }, [
        { entity_id: cover, unique_id: doorId, original_name: null, device_class: 'garage', state: 'closed' },
        { entity_id: battery, unique_id: `${doorId}-battery_level`, original_name: 'Battery', device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', disabled_by: 'integration' },
      ]);
    });
  }

  const api = { FakeHA, scenario, pair, localThings, aladdinDoor, aladdinConnect };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FakeHAKit = api;
})(typeof window !== 'undefined' ? window : globalThis);
