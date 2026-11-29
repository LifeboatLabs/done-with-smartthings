// node tests/unit.test.js  (no dependencies)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const core = require('../done-with-smartthings.js');
const { scenario, pair, localThings } = require('./fake-ha.js');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const NOW = new Date(2026, 10, 28, 14, 2);

async function snapshotOf(s) {
  return core.takeSnapshot(s.ha.api(), NOW, '2026.11.3');
}
const groupFor = (snapshot, device) => core.groups(snapshot).find((g) => g.ids.includes(device.id));

async function moveIt(s, snapshot, group, targetId, moves = []) {
  const api = s.ha.api();
  const live = await core.readLive(api);
  const ext = await core.extended(api, live.entities.filter((e) => e.device_id === targetId).map((e) => e.entity_id));
  const pairs = core.matchEntities(core.groupEntities(snapshot, group.ids), core.newEntities(live, ext, targetId));
  const { plan, target } = await core.prepareMove(api, snapshot, group, targetId, pairs, moves);
  return { plan, target, pairs, run: () => core.run(api, plan.steps) };
}

const reg = (ha, entityId) => ha.entities.find((e) => e.entity_id === entityId);

// ---------- basics ----------

test('days left counts to the end of 15 December', () => {
  assert.strictEqual(core.daysLeft(new Date(2026, 10, 28, 23, 59)), 17);
  assert.strictEqual(core.daysLeft(new Date(2026, 11, 15, 8, 0)), 0);
  assert.strictEqual(core.daysLeft(new Date(2026, 11, 16, 0, 1)), -1);
});

test('Zigbee and network addresses are written one way', () => {
  assert.strictEqual(core.normZigbee('00158D0001AABBCC'), '00:15:8d:00:01:aa:bb:cc');
  assert.strictEqual(core.normZigbee('0x00158d0001aabbcc'), '00:15:8d:00:01:aa:bb:cc');
  assert.strictEqual(core.normZigbee('00:15:8d:00:01:aa:bb:cc'), '00:15:8d:00:01:aa:bb:cc');
  assert.strictEqual(core.normZigbee('1234'), null);
  assert.strictEqual(core.normMac('64-1C-AE-AA-BB-CC'), '64:1c:ae:aa:bb:cc');
});

test('diagnostics are read and slimmed to how each device connects', () => {
  const d = core.readDiagnostics({ data: { devices: { items: [
    { deviceId: 'a', type: 'ZIGBEE', zigbee: { eui: '00158D0001AABBCC' }, locationId: 'secret', ownerId: 'me' },
    { deviceId: 'b', type: 'ZWAVE', zwave: { manufacturerId: '297', productType: 32769, productId: 1 } },
    { deviceId: 'c', type: 'OCF', ocf: { ocfDeviceType: 'oic.d.tv' } },
    { nope: true },
  ] } } });
  assert.deepStrictEqual(Object.keys(d), ['a', 'b', 'c']);
  assert.strictEqual(d.a.eui, '00:15:8d:00:01:aa:bb:cc');
  assert.deepStrictEqual(d.b.zwave, { mfr: 297, type: 32769, id: 1 });
  assert.ok(!JSON.stringify(d).includes('secret'), 'keeps nothing it does not need');
  assert.deepStrictEqual(core.readDiagnostics(null), {});
  assert.deepStrictEqual(core.readDiagnostics({ data: { devices: [{ deviceId: 'x', type: 'HUB' }] } }).x.type, 'HUB');
});

test('devices are sorted into kinds, with or without diagnostics', () => {
  const dev = (f) => Object.assign({ connections: [], identifiers: [] }, f);
  assert.strictEqual(core.classify(dev({}), { type: 'ZWAVE' }), 'zwave');
  assert.strictEqual(core.classify(dev({}), { type: 'OCF', ocf: 'oic.d.tv' }), 'tv');
  assert.strictEqual(core.classify(dev({}), { type: 'OCF', ocf: 'oic.d.refrigerator' }), 'appliance');
  assert.strictEqual(core.classify(dev({}), { type: 'VIPER' }), 'cloud');
  assert.strictEqual(core.classify(dev({}), { type: 'MOBILE' }), 'phone');
  // registry only
  assert.strictEqual(core.classify(dev({ model: 'V3_HUB', connections: [['mac', 'x'], ['zigbee', 'y']] }), null), 'hub');
  assert.strictEqual(core.classify(dev({ connections: [['zigbee', '00:15:8d:00:01:aa:bb:cc']] }), null), 'zigbee');
  assert.strictEqual(core.classify(dev({ serial_number: 'S1' }), null), 'matter');
  assert.strictEqual(core.classify(dev({ manufacturer: 'Samsung Electronics', model: 'X', model_id: 'Y' }), null, [{ entity_id: 'media_player.tv' }]), 'tv');
  assert.strictEqual(core.classify(dev({ manufacturer: 'Samsung Electronics', model: 'X', model_id: 'Y' }), null, [{ entity_id: 'sensor.job' }]), 'appliance');
  assert.strictEqual(core.classify(dev({ manufacturer: 'Philips', model: 'Hue' }), null), 'cloud');
  assert.strictEqual(core.classify(dev({ name: 'Lock' }), null), 'unknown');
});

// ---------- the snapshot ----------

test('the snapshot saves every SmartThings device, entity and automation that uses them', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  assert.strictEqual(snap.devices.length, 9);
  assert.strictEqual(snap.diagnostics, 'saved');
  const kinds = Object.fromEntries(snap.devices.map((d) => [d.name, d.kind]));
  assert.deepStrictEqual(kinds, {
    'SmartThings Hub': 'hub', 'Hallway motion': 'zigbee', 'Kettle plug': 'zigbee', 'Front door': 'zwave', 'Desk lamp': 'matter',
    'Living room TV': 'tv', Washer: 'appliance', 'Bedside button': 'zigbee', 'Guest mode': 'virtual',
  });
  assert.ok(snap.entities.some((e) => e.entity_id === 'scene.good_night'), 'SmartThings scenes too');
  const battery = snap.entities.find((e) => e.entity_id === 'sensor.hallway_motion_battery');
  assert.strictEqual(battery.device_class, 'battery');
  assert.strictEqual(battery.unit, '%');
  const names = snap.configs.map((c) => c.name).sort();
  assert.deepStrictEqual(names, ['Button toggles lamp', 'Hall light at night', 'Kettle off when boiled', 'Leaving home', 'Lock at night', 'Porch light with the door']);
  const yaml = snap.configs.find((c) => c.name === 'Lock at night');
  assert.strictEqual(yaml.config, null, 'YAML automations can\u2019t be changed from the card');
  assert.ok(yaml.yaml && yaml.yaml.actions, 'but they can be read');
  assert.deepStrictEqual(core.stScenes(snap).map((e) => e.entity_id), ['scene.good_night']);
  assert.strictEqual(snap.areas.hallway, 'Hallway');
  assert.ok(!s.ha.calls.some((c) => c.type && /update|remove|expose/.test(c.type)), 'taking a snapshot changes nothing');
  assert.ok(!s.ha.calls.some((c) => c.rest === 'POST'), 'taking a snapshot changes nothing');
});

test('a snapshot can be saved in Home Assistant and read back', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  await core.save(s.ha.api(), { snapshot: snap, moves: [] });
  const back = await core.load(s.ha.api());
  assert.strictEqual(back.snapshot.devices.length, 9);
  assert.deepStrictEqual(back.moves, []);
  const empty = await core.load(scenario().ha.api());
  assert.deepStrictEqual(empty, { snapshot: null, moves: [] });
  const huge = { snapshot: { blob: 'x'.repeat(core.MAX_SAVE + 1) }, moves: [] };
  await assert.rejects(core.save(s.ha.api(), huge), /too big/);
});

test('taking the snapshot again keeps devices that have gone since', async () => {
  const s = scenario();
  const first = await snapshotOf(s);
  s.ha.removeDevice(s.ids.motion.device.id);
  s.ha.stopIntegration('smartthings');
  const second = core.mergeSnapshot(first, await core.takeSnapshot(s.ha.api(), new Date(2026, 11, 16), '2026.12.0'));
  assert.strictEqual(second.devices.length, 9);
  assert.ok(second.entities.some((e) => e.entity_id === 'binary_sensor.hallway_motion'));
  assert.strictEqual(second.first, first.taken);
  const kettle = second.devices.find((d) => d.name === 'Kettle plug');
  assert.ok(kettle.diag && kettle.diag.eui, 'keeps diagnostics from when SmartThings still worked');
  assert.strictEqual(second.diagnostics, 'saved');
});

// ---------- finding the new device ----------

test('a Zigbee device is found on ZHA by its address', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.motion.device);
  let live = await core.readLive(s.ha.api());
  assert.strictEqual(core.statusOf(group, live, []).status, 'waiting');
  s.ha.removeDevice(s.ids.motion.device.id);
  live = await core.readLive(s.ha.api());
  assert.strictEqual(core.statusOf(group, live, []).status, 'gone');
  const z = pair(s.ha, s.zha, { name: 'LUMI lumi.sensor_motion.aq2', manufacturer: 'LUMI', model: 'lumi.sensor_motion.aq2', connections: [['zigbee', '00:15:8d:00:01:aa:bb:cc']] }, []);
  live = await core.readLive(s.ha.api());
  const st = core.statusOf(group, live, []);
  assert.strictEqual(st.status, 'found');
  assert.strictEqual(st.match.device.id, z.device.id);
  assert.strictEqual(st.match.how, 'zigbee');
  // the hub's own Zigbee address never matches the coordinator
  const hub = groupFor(snap, s.ids.hub.device);
  assert.strictEqual(core.statusOf(hub, live, []).status, 'stays');
});

test('a Zigbee device is found on Zigbee2MQTT by its identifier', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  s.ha.removeDevice(s.ids.kettle.device.id);
  const z = pair(s.ha, s.mqtt, { name: 'Kettle', manufacturer: 'SONOFF', model: 'Zigbee smart plug', model_id: 'S26R2ZB', identifiers: [['mqtt', 'zigbee2mqtt_0x00124b0022334455']] }, []);
  const st = core.statusOf(groupFor(snap, s.ids.kettle.device), await core.readLive(s.ha.api()), []);
  assert.strictEqual(st.status, 'found');
  assert.strictEqual(st.match.device.id, z.device.id);
});

test('Matter is found by serial number, a TV by its network address, Z-Wave by its model', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const m = pair(s.ha, s.matter, { name: 'Nanoleaf bulb', serial_number: 'NL-SN-0042', identifiers: [['matter', 'serial_NL-SN-0042'], ['matter', 'deviceid_ABC-1']] }, []);
  const t = pair(s.ha, s.samsungtv, { name: 'Samsung Q80C', connections: [['mac', '64:1C:AE:AA:BB:CC']] }, []);
  const w = pair(s.ha, s.zwave, { name: 'Yale lock', identifiers: [['zwave_js', '3245146787-5'], ['zwave_js', '3245146787-5-297:32769:1']] }, []);
  const live = await core.readLive(s.ha.api());
  const lamp = core.statusOf(groupFor(snap, s.ids.lamp.device), live, []);
  assert.strictEqual(lamp.match.device.id, m.device.id);
  assert.strictEqual(lamp.match.how, 'serial');
  const tv = core.statusOf(groupFor(snap, s.ids.tv.device), live, []);
  assert.strictEqual(tv.match.device.id, t.device.id);
  assert.strictEqual(tv.match.how, 'mac');
  const lock = core.statusOf(groupFor(snap, s.ids.lock.device), live, []);
  assert.strictEqual(lock.status, 'found');
  assert.strictEqual(lock.match.device.id, w.device.id);
  assert.strictEqual(lock.match.sure, false, 'a model match is a guess, so the card asks');
  // the washer isn't on LocalThings yet, so it waits; the virtual switch has nowhere to go
  assert.strictEqual(core.statusOf(groupFor(snap, s.ids.washer.device), live, []).status, 'waiting');
  assert.strictEqual(core.statusOf(groupFor(snap, s.ids.virtual.device), live, []).status, 'stays');
});

// ---------- pairing entities ----------

test('entities pair up by kind, class and unit, never across domains', () => {
  const e = (id, f) => Object.assign({ id, entity_id: id, domain: id.split('.')[0], device_class: null, unit: null, state_class: null, entity_category: null, original_name: null, disabled_by: null }, f);
  const olds = [
    e('binary_sensor.hall', { device_class: 'motion', original_name: 'Motion' }),
    e('sensor.hall_battery', { device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', original_name: 'Battery' }),
    e('sensor.hall_temperature', { device_class: 'temperature', unit: '°C', state_class: 'measurement', original_name: 'Temperature' }),
    e('switch.hall', {}),
  ];
  const news = [
    e('binary_sensor.lumi_occupancy', { device_class: 'occupancy', original_name: 'Occupancy' }),
    e('sensor.lumi_battery', { device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', original_name: 'Battery' }),
    e('sensor.lumi_illuminance', { device_class: 'illuminance', unit: 'lx', state_class: 'measurement', original_name: 'Illuminance' }),
    e('sensor.lumi_rssi', { device_class: 'signal_strength', unit: 'dBm', state_class: 'measurement', entity_category: 'diagnostic', disabled_by: 'integration' }),
    e('light.hall', {}),
  ];
  const pairs = core.matchEntities(olds, news);
  assert.deepStrictEqual(pairs, { 'binary_sensor.hall': 'binary_sensor.lumi_occupancy', 'sensor.hall_battery': 'sensor.lumi_battery' });
  assert.strictEqual(core.scorePair(olds[3], news[4]), -Infinity);
  const temp2 = e('sensor.new_temp', { device_class: 'temperature', unit: '°F', state_class: 'measurement', original_name: 'Temperature' });
  assert.deepStrictEqual(core.matchEntities([olds[2]], [temp2]), { 'sensor.hall_temperature': 'sensor.new_temp' }, '°C and °F are the same kind of unit');
});

test('ids are replaced exactly, and entity IDs are found on word boundaries', () => {
  const a = 'a'.repeat(32);
  const b = 'b'.repeat(32);
  const { value, changed } = core.rewrite({ device_id: a, list: [a, 'x'], t: `{{ device_attr('${a}', 'name') }}`, other: 'aaaa' }, { [a]: b });
  assert.deepStrictEqual(value, { device_id: b, list: [b, 'x'], t: `{{ device_attr('${b}', 'name') }}`, other: 'aaaa' });
  assert.strictEqual(changed, 3);
  assert.deepStrictEqual(core.mentions({ e: 'sensor.power_2' }, ['sensor.power']), []);
  assert.deepStrictEqual(core.mentions({ e: ['sensor.power'] }, ['sensor.power']), ['sensor.power']);
  assert.deepStrictEqual(core.mentions({ t: "{{ states('sensor.power') }}" }, ['sensor.power']), ['sensor.power']);
});

// ---------- moving ----------

test('moving a Zigbee sensor keeps its entity IDs, names, room and history, and undo puts it back', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.motion.device);
  s.ha.removeDevice(s.ids.motion.device.id); // removed in the SmartThings app
  const z = pair(s.ha, s.zha, { name: 'LUMI lumi.sensor_motion.aq2', manufacturer: 'LUMI', model: 'lumi.sensor_motion.aq2', connections: [['zigbee', '00:15:8d:00:01:aa:bb:cc']] }, [
    { entity_id: 'binary_sensor.lumi_lumi_sensor_motion_aq2_motion', original_name: 'Motion', device_class: 'motion', state: 'off' },
    { entity_id: 'sensor.lumi_lumi_sensor_motion_aq2_battery', original_name: 'Battery', device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', state: '100' },
    { entity_id: 'sensor.lumi_lumi_sensor_motion_aq2_illuminance', original_name: 'Illuminance', device_class: 'illuminance', unit: 'lx', state_class: 'measurement', state: '30' },
    { entity_id: 'sensor.lumi_lumi_sensor_motion_aq2_rssi', original_name: 'RSSI', device_class: 'signal_strength', unit: 'dBm', entity_category: 'diagnostic', disabled_by: 'integration' },
  ]);
  const before = s.ha.history['binary_sensor.hallway_motion'].slice();
  const { plan, run } = await moveIt(s, snap, group, z.device.id);
  assert.ok(plan.ok, plan.blockers.join(' '));
  assert.deepStrictEqual(plan.moved.map((p) => p.from).sort(), ['binary_sensor.hallway_motion', 'sensor.hallway_motion_battery']);
  assert.deepStrictEqual(plan.unmatched, ['sensor.hallway_motion_temperature']);
  assert.deepStrictEqual(plan.removals, [], 'SmartThings already removed its entities');
  assert.deepStrictEqual(plan.updates, [], 'the automation uses the entity ID, which is kept');
  const result = await run();
  assert.ok(result.ok, JSON.stringify(result.failed));
  const motion = reg(s.ha, 'binary_sensor.hallway_motion');
  assert.strictEqual(motion.device_id, z.device.id);
  assert.strictEqual(motion.platform, 'zha');
  const dev = s.ha.devices.find((d) => d.id === z.device.id);
  assert.strictEqual(dev.name_by_user, 'Hallway motion');
  assert.strictEqual(dev.area_id, 'hallway');
  // history stays with the entity ID and carries on
  assert.deepStrictEqual(s.ha.history['binary_sensor.hallway_motion'], before);
  assert.ok(s.ha.warnings.some((w) => w.includes('binary_sensor.hallway_motion')));
  s.ha.record('binary_sensor.hallway_motion', 'on');
  assert.strictEqual(s.ha.history['binary_sensor.hallway_motion'].length, before.length + 1);
  // undo
  const back = await core.run(s.ha.api(), core.undoSteps(result.done));
  assert.ok(back.ok, JSON.stringify(back.failed));
  assert.ok(reg(s.ha, 'binary_sensor.lumi_lumi_sensor_motion_aq2_motion'));
  assert.ok(!reg(s.ha, 'binary_sensor.hallway_motion'));
  assert.strictEqual(s.ha.devices.find((d) => d.id === z.device.id).name_by_user, null);
  assert.strictEqual(s.ha.devices.find((d) => d.id === z.device.id).area_id, null);
});

test('after 15 December: leftovers are removed, device automations are pointed at the new device', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.kettle.device);
  s.ha.stopIntegration('smartthings');
  const oldSwitchId = s.uuid('switch.kettle');
  const oldPowerId = s.uuid('sensor.kettle_power');
  const z = pair(s.ha, s.zha, { name: 'SONOFF S26R2ZB', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
    { entity_id: 'switch.sonoff_s26r2zb', original_name: null, state: 'off' },
    { entity_id: 'sensor.sonoff_s26r2zb_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' },
    { entity_id: 'sensor.sonoff_s26r2zb_summation_delivered', original_name: 'Summation delivered', device_class: 'energy', unit: 'kWh', state_class: 'total_increasing', state: '12.4' },
  ]);
  const { plan, run } = await moveIt(s, snap, group, z.device.id);
  assert.ok(plan.ok, plan.blockers.join(' '));
  assert.deepStrictEqual(plan.removals.sort(), ['sensor.kettle_energy', 'sensor.kettle_power', 'switch.kettle']);
  assert.deepStrictEqual(plan.updates.map((u) => u.name), ['Kettle off when boiled']);
  assert.deepStrictEqual(plan.handEdits, []);
  const result = await run();
  assert.ok(result.ok, JSON.stringify(result.failed));
  const sw = reg(s.ha, 'switch.kettle');
  assert.strictEqual(sw.platform, 'zha');
  assert.strictEqual(sw.icon, 'mdi:kettle');
  assert.deepStrictEqual(sw.aliases, ['Kettle', null]);
  assert.strictEqual(sw.options['cloud.alexa'].should_expose, true, 'still shared with Alexa');
  assert.deepStrictEqual(reg(s.ha, 'sensor.kettle_energy').labels, ['energy']);
  const auto = s.ha.configs.automation['1700000000002'];
  const text = JSON.stringify(auto);
  assert.ok(!text.includes(s.ids.kettle.device.id) && !text.includes(oldSwitchId) && !text.includes(oldPowerId));
  assert.strictEqual(auto.triggers[0].device_id, z.device.id);
  assert.strictEqual(auto.triggers[0].entity_id, reg(s.ha, 'sensor.kettle_power').id);
  assert.strictEqual(auto.actions[0].entity_id, sw.id);
  assert.ok(auto.actions[1].data.message.includes(z.device.id), 'inside templates too');
  // undo restores the automation exactly
  const back = await core.run(s.ha.api(), core.undoSteps(result.done));
  assert.ok(back.ok, JSON.stringify(back.failed));
  assert.ok(JSON.stringify(s.ha.configs.automation['1700000000002']).includes(oldSwitchId));
  assert.ok(reg(s.ha, 'switch.sonoff_s26r2zb'));
});

test('the move waits while SmartThings still has the device', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.lock.device);
  const w = pair(s.ha, s.zwave, { name: 'Yale lock', identifiers: [['zwave_js', '3245146787-5-297:32769:1']] }, [
    { entity_id: 'lock.yale_lock', original_name: null, state: 'locked' },
    { entity_id: 'sensor.yale_lock_battery', original_name: 'Battery', device_class: 'battery', unit: '%', state_class: 'measurement', entity_category: 'diagnostic', state: '64' },
  ]);
  const { plan } = await moveIt(s, snap, group, w.device.id);
  assert.strictEqual(plan.ok, false);
  assert.ok(plan.blockers.some((b) => b.includes('SmartThings still has')));
  assert.ok(!s.ha.calls.some((c) => c.type && /update|remove/.test(c.type)), 'nothing was changed');
  // once it's removed from SmartThings, it goes ahead, and says what it can't change
  s.ha.removeDevice(s.ids.lock.device.id);
  const again = await moveIt(s, snap, group, w.device.id);
  assert.ok(again.plan.ok, again.plan.blockers.join(' '));
  assert.deepStrictEqual(again.plan.handEdits, ['Lock at night'], 'only YAML that uses the device itself');
  assert.deepStrictEqual(again.plan.updates.map((u) => u.name), ['Leaving home']);
  const result = await again.run();
  assert.ok(result.ok);
  assert.strictEqual(s.ha.configs.script.leaving_home.sequence[0].target.device_id, w.device.id);
});

test('a Samsung appliance is found on LocalThings by its device ID, and waits for SmartThings to let go', async () => {
  const s = scenario();
  s.ids.washer.device.area_id = 'kitchen';
  s.ha.addEntity(s.st, s.ids.washer.device, { entity_id: 'sensor.washer_machine_state', platform: 'smartthings', original_name: 'Machine state', state: 'stop' });
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.washer.device);
  assert.strictEqual(group.device.kind, 'appliance');
  assert.ok(core.kind('appliance').moves);
  // another appliance with its own ID isn't taken for the washer
  localThings(s.ha, { id: 'b1d2c3e4-0000-4000-8000-000000000099', type: 'dryer', model: 'DV90T', host: '192.168.1.51' }, []);
  assert.strictEqual(core.statusOf(group, await core.readLive(s.ha.api()), []).status, 'waiting');
  // the washer, with the SmartThings ID in capitals: case doesn't matter
  const lt = localThings(s.ha, { id: s.ids.washer.stId.toUpperCase(), type: 'washer', model: 'WW90T554DAW', host: '192.168.1.50' }, [
    { entity_id: 'sensor.samsung_washer_ww90t554daw_machine_state', original_name: 'Machine state', state: 'stop' },
  ]);
  const st = core.statusOf(group, await core.readLive(s.ha.api()), []);
  assert.strictEqual(st.status, 'found');
  assert.strictEqual(st.match.how, 'id');
  assert.strictEqual(st.match.device.id, lt.device.id);
  // before 15 December SmartThings still has it: the card waits, and never says to remove it there
  const { plan } = await moveIt(s, snap, group, lt.device.id);
  assert.strictEqual(plan.ok, false);
  const why = plan.blockers.join(' ');
  assert.ok(why.includes('Keep it in the SmartThings app'), why);
  assert.ok(!why.includes('Remove it in the SmartThings app'), why);
  assert.ok(!s.ha.calls.some((c) => c.type && /update|remove/.test(c.type)), 'nothing was changed');
  // once the free connection has ended, it moves: entity ID (so history), name and room
  s.ha.stopIntegration('smartthings');
  const again = await moveIt(s, snap, group, lt.device.id);
  assert.ok(again.plan.ok, again.plan.blockers.join(' '));
  const result = await again.run();
  assert.ok(result.ok, JSON.stringify(result.failed));
  assert.strictEqual(reg(s.ha, 'sensor.washer_machine_state').platform, 'localthings');
  const dev = s.ha.devices.find((d) => d.id === lt.device.id);
  assert.strictEqual(dev.name_by_user, 'Washer');
  assert.strictEqual(dev.area_id, 'kitchen');
});

test('an undo that stops part way can carry on from where it stopped', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.kettle.device);
  s.ha.removeDevice(s.ids.kettle.device.id);
  const z = pair(s.ha, s.zha, { name: 'SONOFF', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
    { entity_id: 'switch.sonoff', original_name: null, state: 'off' },
    { entity_id: 'sensor.sonoff_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' }]);
  const { plan, target, run } = await moveIt(s, snap, group, z.device.id);
  const result = await run();
  assert.ok(result.ok);
  const move = core.moveRecord(group, target, plan, result, NOW);
  // someone gives sensor.kettle_power another name by hand, so undoing that one fails
  await s.ha.ws({ type: 'config/entity_registry/update', entity_id: 'sensor.kettle_power', new_entity_id: 'sensor.kettle_watts' });
  const first = await core.run(s.ha.api(), core.undoSteps(move.done));
  assert.strictEqual(first.ok, false);
  core.afterUndo(move, first);
  assert.strictEqual(move.undone, false);
  assert.ok(move.undoFailed);
  // they put the name back and try again: only what's left is undone
  await s.ha.ws({ type: 'config/entity_registry/update', entity_id: 'sensor.kettle_watts', new_entity_id: 'sensor.kettle_power' });
  const second = await core.run(s.ha.api(), core.undoSteps(move.done));
  assert.ok(second.ok, JSON.stringify(second.failed));
  core.afterUndo(move, second);
  assert.strictEqual(move.undone, true);
  assert.ok(reg(s.ha, 'switch.sonoff') && reg(s.ha, 'sensor.sonoff_power'));
  assert.ok(JSON.stringify(s.ha.configs.automation['1700000000002']).includes(s.ids.kettle.device.id));
});

test('after the cutoff, unavailable SmartThings entities count as leftovers even before a restart', () => {
  const live = { entries: [{ entry_id: 'st', domain: 'smartthings', state: 'loaded' }],
    states: { 'switch.kettle': { state: 'unavailable', attributes: {} }, 'switch.lamp': { state: 'on', attributes: {} } } };
  const kettle = { entity_id: 'switch.kettle', config_entry_id: 'st' };
  assert.strictEqual(core.isLeftover(kettle, live, new Date(2026, 11, 10)), false, 'before the cutoff it may only be offline');
  assert.strictEqual(core.isLeftover(kettle, live, new Date(2026, 11, 16)), true);
  assert.strictEqual(core.isLeftover({ entity_id: 'switch.lamp', config_entry_id: 'st' }, live, new Date(2026, 11, 16)), false, 'still working: SmartThings has it');
  live.entries[0].state = 'setup_error';
  assert.strictEqual(core.isLeftover(kettle, live, new Date(2026, 11, 10)), true);
});

test('a name another entity already uses stops the move', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.lamp.device);
  s.ha.removeDevice(s.ids.lamp.device.id);
  const other = s.ha.addEntry('hue', 'Hue');
  pair(s.ha, other, { name: 'Hue lamp' }, [{ entity_id: 'light.desk_lamp', original_name: null, state: 'on' }]);
  const m = pair(s.ha, s.matter, { name: 'Nanoleaf bulb', serial_number: 'NL-SN-0042' }, [{ entity_id: 'light.nanoleaf_bulb', original_name: null, state: 'on' }]);
  const { plan } = await moveIt(s, snap, group, m.device.id);
  assert.strictEqual(plan.ok, false);
  assert.ok(plan.blockers[0].includes('light.desk_lamp is already used by another entity'));
});

test('a device that already took over from another one is not offered again', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  s.ha.removeDevice(s.ids.motion.device.id);
  const z = pair(s.ha, s.zha, { name: 'LUMI', connections: [['zigbee', '00:15:8d:00:01:aa:bb:cc']] }, [
    { entity_id: 'binary_sensor.lumi_motion', original_name: 'Motion', device_class: 'motion', state: 'off' }]);
  const group = groupFor(snap, s.ids.motion.device);
  const { plan, target, run } = await moveIt(s, snap, group, z.device.id);
  const result = await run();
  const moves = [core.moveRecord(group, target, plan, result, NOW)];
  const live = await core.readLive(s.ha.api());
  assert.strictEqual(core.statusOf(group, live, moves).status, 'moved');
  assert.ok(!core.candidates(live, moves).some((d) => d.id === z.device.id));
  const other = groupFor(snap, s.ids.button.device);
  const second = await moveIt(s, snap, other, z.device.id, moves);
  assert.ok(second.plan.blockers.some((b) => b.includes('already took over')));
});

test('a move that fails half way can be undone', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.kettle.device);
  s.ha.removeDevice(s.ids.kettle.device.id);
  const z = pair(s.ha, s.zha, { name: 'SONOFF', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
    { entity_id: 'switch.sonoff', original_name: null, state: 'off' },
    { entity_id: 'sensor.sonoff_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' }]);
  const { plan } = await moveIt(s, snap, group, z.device.id);
  const realWs = s.ha.ws.bind(s.ha);
  s.ha.ws = (m) => (m.type === 'config/device_registry/update' ? Promise.reject({ code: 'home_assistant_error', message: 'Device is busy' }) : realWs(m));
  const result = await core.run(s.ha.api(), plan.steps);
  assert.strictEqual(result.ok, false);
  assert.strictEqual(result.failed.error, 'Device is busy');
  assert.ok(reg(s.ha, 'switch.kettle'), 'the steps before it were done');
  s.ha.ws = realWs;
  const back = await core.run(s.ha.api(), core.undoSteps(result.done));
  assert.ok(back.ok);
  assert.ok(reg(s.ha, 'switch.sonoff') && !reg(s.ha, 'switch.kettle'));
});

test('an automation Home Assistant won\u2019t take is reported, and the move carries on', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.kettle.device);
  s.ha.removeDevice(s.ids.kettle.device.id);
  const z = pair(s.ha, s.zha, { name: 'SONOFF', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
    { entity_id: 'switch.sonoff', original_name: null, state: 'off' },
    { entity_id: 'sensor.sonoff_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' }]);
  const { plan, target } = await moveIt(s, snap, group, z.device.id);
  const realRest = s.ha.rest.bind(s.ha);
  s.ha.rest = (method, p, body) => (method === 'POST' ? Promise.reject({ body: { message: 'Message malformed: invalid trigger' } }) : realRest(method, p, body));
  const result = await core.run(s.ha.api(), plan.steps);
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.skipped.map((x) => [x.name, x.error]), [['Kettle off when boiled', 'Message malformed: invalid trigger']]);
  assert.strictEqual(reg(s.ha, 'switch.kettle').device_id, z.device.id);
  const record = core.moveRecord(group, target, plan, result, NOW);
  assert.strictEqual(record.ok, true);
  assert.strictEqual(record.skipped.length, 1);
});

test('an automation using two SmartThings devices waits, then both are fixed at once', async () => {
  const s = scenario();
  const kettle = s.ids.kettle.device;
  const lamp = s.ids.lamp.device;
  s.ha.addAutomation('1700000000009', 'Lamp on with the kettle', {
    triggers: [{ trigger: 'device', device_id: kettle.id, entity_id: s.uuid('switch.kettle'), domain: 'switch', type: 'turned_on' }],
    actions: [{ device_id: lamp.id, entity_id: s.uuid('light.desk_lamp'), domain: 'light', type: 'turn_on' }],
  });
  const snap = await snapshotOf(s);
  s.ha.removeDevice(kettle.id);
  s.ha.removeDevice(lamp.id);
  const z = pair(s.ha, s.zha, { name: 'SONOFF', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
    { entity_id: 'switch.sonoff', original_name: null, state: 'off' },
    { entity_id: 'sensor.sonoff_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' }]);
  const first = await moveIt(s, snap, groupFor(snap, kettle), z.device.id);
  assert.ok(first.plan.ok, first.plan.blockers.join(' '));
  assert.deepStrictEqual(first.plan.waiting.map((w) => [w.name, w.waitingFor]), [['Lamp on with the kettle', ['Desk lamp']]]);
  assert.ok(!first.plan.updates.some((u) => u.name === 'Lamp on with the kettle'), 'Home Assistant would refuse it now');
  const r1 = await first.run();
  assert.ok(r1.ok && r1.skipped.length === 0, JSON.stringify(r1.skipped));
  const moves = [core.moveRecord(groupFor(snap, kettle), first.target, first.plan, r1, NOW)];
  const m = pair(s.ha, s.matter, { name: 'Nanoleaf bulb', serial_number: 'NL-SN-0042' }, [{ entity_id: 'light.nanoleaf_bulb', original_name: null, state: 'on' }]);
  const second = await moveIt(s, snap, groupFor(snap, lamp), m.device.id, moves);
  assert.deepStrictEqual(second.plan.waiting, []);
  assert.ok(second.plan.updates.some((u) => u.name === 'Lamp on with the kettle'));
  assert.ok((await second.run()).ok);
  const auto = s.ha.configs.automation['1700000000009'];
  assert.strictEqual(auto.triggers[0].device_id, z.device.id);
  assert.strictEqual(auto.triggers[0].entity_id, reg(s.ha, 'switch.kettle').id);
  assert.strictEqual(auto.actions[0].device_id, m.device.id);
  assert.strictEqual(auto.actions[0].entity_id, reg(s.ha, 'light.desk_lamp').id);
});

test('an automation using an old entity that has no match is left for you to change', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  s.ha.removeDevice(s.ids.kettle.device.id);
  const z = pair(s.ha, s.zha, { name: 'SONOFF', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
    { entity_id: 'switch.sonoff', original_name: null, state: 'off' }]);
  const { plan } = await moveIt(s, snap, groupFor(snap, s.ids.kettle.device), z.device.id);
  assert.deepStrictEqual(plan.waiting.map((w) => [w.name, w.waitingFor]), [['Kettle off when boiled', []]]);
  assert.deepStrictEqual(plan.breaks.map((b) => [b.name, b.lost]), [['Kettle off when boiled', ['sensor.kettle_power']]]);
});

test('names from before 2026.11 lose the device name in front, as Home Assistant\u2019s own update does', async () => {
  assert.strictEqual(core.stripPrefix('Kettle plug Power', 'Kettle plug'), 'Power');
  assert.strictEqual(core.stripPrefix('kettle plug power', 'Kettle plug'), 'Power');
  assert.strictEqual(core.stripPrefix('Kettle plug - iPhone', 'Kettle plug'), 'iPhone');
  assert.strictEqual(core.stripPrefix('Kettle plug', 'Kettle plug'), '');
  assert.strictEqual(core.stripPrefix('Kettle plugs', 'Kettle plug'), null);
  assert.strictEqual(core.stripPrefix('Lamp', 'Kettle plug'), null);
  const head = { name: 'Kettle plug', name_by_user: null };
  const o = { name: 'Kettle plug Power', aliases: ['Kettle'], area_id: null };
  assert.deepStrictEqual(core.namesFor(o, head, '2026.10.2', '2026.12.0'), { name: 'Power', aliases: [null, 'Kettle'] });
  assert.deepStrictEqual(core.namesFor(o, head, '2026.12.0', '2026.12.1'), { name: 'Kettle plug Power', aliases: ['Kettle'] }, 'same version: as it was');
  assert.deepStrictEqual(core.namesFor({ ...o, area_id: 'kitchen' }, head, '2026.10.2', '2026.12.0').name, 'Kettle plug Power', 'Home Assistant keeps names of entities with their own room');
  // the whole move, with a snapshot from 2026.10
  const s = scenario();
  const snap = await core.takeSnapshot(s.ha.api(), NOW, '2026.10.2');
  const power = snap.entities.find((e) => e.entity_id === 'sensor.kettle_power');
  power.name = 'Kettle plug Watts';
  s.ha.removeDevice(s.ids.kettle.device.id);
  const z = pair(s.ha, s.zha, { name: 'SONOFF', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
    { entity_id: 'switch.sonoff', original_name: null, state: 'off' },
    { entity_id: 'sensor.sonoff_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' }]);
  const group = groupFor(snap, s.ids.kettle.device);
  const api = s.ha.api();
  const live = await core.readLive(api);
  const ext = await core.extended(api, live.entities.filter((e) => e.device_id === z.device.id).map((e) => e.entity_id));
  const pairs = core.matchEntities(core.groupEntities(snap, group.ids), core.newEntities(live, ext, z.device.id));
  const { plan } = await core.prepareMove(api, snap, group, z.device.id, pairs, [], '2026.12.0');
  assert.ok((await core.run(api, plan.steps)).ok);
  assert.strictEqual(reg(s.ha, 'sensor.kettle_power').name, 'Watts');
  assert.deepStrictEqual(reg(s.ha, 'switch.kettle').aliases, ['Kettle', null], 'already had the computed name: as it was');
});

test('parts of a SmartThings device move with it', () => {
  const snap = { devices: [
    { id: 'p', kind: 'zigbee', via_device_id: null },
    { id: 'c1', kind: 'unknown', via_device_id: 'p' },
    { id: 'c2', kind: 'unknown', via_device_id: 'c1' },
    { id: 'z', kind: 'zigbee', via_device_id: 'hub' },
    { id: 'hub', kind: 'hub', via_device_id: null },
  ], entities: [] };
  const groups = core.groups(snap);
  assert.deepStrictEqual(groups.map((g) => [g.id, g.ids]), [['p', ['p', 'c1', 'c2']], ['z', ['z']], ['hub', ['hub']]]);
});

test('newer Home Assistant: one integration per device, and child devices', async () => {
  const s = scenario();
  const snap = await snapshotOf(s);
  const group = groupFor(snap, s.ids.kettle.device);
  s.ha.removeDevice(s.ids.kettle.device.id);
  // a two-socket plug: Home Assistant 2026.9 can put each socket on a child device
  const z = pair(s.ha, s.zha, { name: 'Double plug', connections: [['zigbee', '00:12:4b:00:22:33:44:55']] }, [
    { entity_id: 'sensor.double_plug_power', original_name: 'Power', device_class: 'power', unit: 'W', state_class: 'measurement', state: '0' }]);
  const child = s.ha.addDevice(s.zha, { name: 'Socket 1', parent_device_id: z.device.id });
  s.ha.addEntity(s.zha, child, { entity_id: 'switch.double_plug_socket_1', original_name: null, state: 'off' });
  for (const d of s.ha.devices) { d.config_entry_id = d.config_entries[0]; delete d.config_entries; delete d.primary_config_entry; }
  const live = await core.readLive(s.ha.api());
  assert.ok(!core.candidates(live, []).some((d) => d.id === child.id), 'child devices are picked through their parent');
  assert.strictEqual(core.entryDomain(live, z.device), 'zha');
  const st = core.statusOf(group, live, []);
  assert.strictEqual(st.match.device.id, z.device.id);
  const { plan, run } = await moveIt(s, snap, group, z.device.id);
  assert.ok(plan.ok, plan.blockers.join(' '));
  assert.deepStrictEqual(plan.moved.map((m) => m.from).sort(), ['sensor.kettle_power', 'switch.kettle']);
  assert.ok((await run()).ok);
  assert.strictEqual(reg(s.ha, 'switch.kettle').device_id, child.id);
});

test('moving needs Home Assistant 2026.8 or later', () => {
  assert.strictEqual(core.haTooOld('2026.7.4'), true);
  assert.strictEqual(core.haTooOld('2025.12.0'), true);
  assert.strictEqual(core.haTooOld('2026.8.0'), false);
  assert.strictEqual(core.haTooOld('2026.12.0b1'), false);
  assert.strictEqual(core.haTooOld('2026.12.0.dev20261120'), false);
  assert.strictEqual(core.haTooOld(undefined), false);
});

// ---------- wording and housekeeping ----------

test('what people read is plain: no jargon', () => {
  const text = JSON.stringify(core.KINDS) + JSON.stringify(core.HOW_FOUND);
  for (const word of ['IEEE', 'OCF', 'VIPER', 'registry', 'UUID', 'websocket', 'EUI', 'fabric', 'click here']) {
    assert.ok(!text.toLowerCase().includes(word.toLowerCase()), word);
  }
  for (const k of core.KINDS) for (const [, key] of k.links) assert.ok(core.LINKS[key], key);
});

test('the version is the same everywhere', () => {
  const root = path.join(__dirname, '..');
  const src = fs.readFileSync(path.join(root, 'done-with-smartthings.js'), 'utf8');
  assert.ok(src.startsWith(`/*\n * Done With SmartThings ${core.VERSION}\n`));
  const hacs = JSON.parse(fs.readFileSync(path.join(root, 'hacs.json'), 'utf8'));
  assert.strictEqual(hacs.filename, 'done-with-smartthings.js');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert.ok(readme.includes(core.VERSION), 'README names the version');
});

(async () => {
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      console.log('ok   ' + t.name);
    } catch (err) {
      failed++;
      console.log('FAIL ' + t.name);
      console.log(err && err.stack ? err.stack : err);
    }
  }
  console.log(`\n${tests.length - failed} of ${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
