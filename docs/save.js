/*
 * Save your SmartThings setup: part of Done With SmartThings.
 * https://github.com/LifeboatLabs/done-with-smartthings
 * MIT licence. Made by Lifeboat Labs with help from Claude (an AI by Anthropic).
 * Not made by, or connected with, Samsung or SmartThings.
 *
 * Reads your homes, rooms, devices, scenes and routines from SmartThings with a token you make,
 * and saves them as a spreadsheet and a file. The token only goes to SmartThings (the page's
 * Content Security Policy allows no other connection), and it isn't kept anywhere.
 */
(function () {
  'use strict';

  const core = {};
  core.VERSION = '0.1.0';
  core.API = 'https://api.smartthings.com/v1';
  core.TOKENS = 'https://account.smartthings.com/tokens';
  core.MAX_PAGES = 100;

  // ---------- how a device connects, in plain words ----------

  core.formatEui = function (value) {
    const hex = String(value || '').toLowerCase().replace(/[^0-9a-f]/g, '');
    return hex.length === 16 ? hex.match(/../g).join(':') : (value ? String(value) : '');
  };

  core.connection = function (d) {
    const type = String((d && d.type) || '').toUpperCase();
    const ocf = (d && d.ocf) || {};
    const viper = (d && d.viper) || {};
    switch (type) {
      case 'ZIGBEE': return { kind: 'zigbee', text: 'Zigbee' };
      case 'ZWAVE': return { kind: 'zwave', text: 'Z-Wave' };
      case 'MATTER': return { kind: 'matter', text: 'Matter' };
      case 'LAN': return { kind: 'lan', text: 'Your home network' };
      case 'OCF': return ocf.ocfDeviceType === 'oic.d.tv' ? { kind: 'tv', text: 'Samsung TV (Wi-Fi)' } : { kind: 'appliance', text: 'Samsung appliance (Wi-Fi)' };
      case 'IR_OCF': return { kind: 'infrared', text: 'Infrared, through a Samsung device' };
      case 'VIPER': return { kind: 'cloud', text: viper.manufacturerName ? `${viper.manufacturerName}’s cloud` : 'Its maker’s cloud' };
      case 'ENDPOINT_APP': return { kind: 'cloud', text: 'Another app’s cloud' };
      case 'HUB': return { kind: 'hub', text: 'SmartThings hub' };
      case 'MOBILE': return { kind: 'phone', text: 'Phone' };
      case 'VIRTUAL': return { kind: 'virtual', text: 'Virtual (only in SmartThings)' };
      case 'BLE': case 'BLE_D2D': return { kind: 'bluetooth', text: 'Bluetooth' };
      case '': return { kind: 'unknown', text: 'Not known' };
      default: return { kind: 'other', text: `Other (${type.toLowerCase()})` };
    }
  };

  core.deviceName = (d) => (d && (d.label || d.name)) || 'Unnamed device';

  core.brandOf = function (d) {
    return (d.viper && d.viper.manufacturerName) || (d.ocf && d.ocf.manufacturerName) || d.deviceManufacturerCode || '';
  };

  core.modelOf = function (d) {
    if (d.viper && d.viper.modelName) return String(d.viper.modelName);
    if (d.ocf && d.ocf.modelNumber) return String(d.ocf.modelNumber).split('|')[0];
    return '';
  };

  // The detail that tells two identical devices apart when you add them again somewhere else.
  core.addressOf = function (d) {
    if (d.zigbee && d.zigbee.eui) return 'Zigbee address ' + core.formatEui(d.zigbee.eui);
    if (d.zwave && d.zwave.networkId) return 'Z-Wave node ' + String(d.zwave.networkId);
    return '';
  };

  // ---------- reading what SmartThings sends ----------

  // A location's map position isn't needed to move house, and it says where you live:
  // it's left out, so the file is safer to share when you ask for help.
  core.slimLocation = function (l) {
    const out = Object.assign({}, l);
    for (const k of ['latitude', 'longitude', 'regionRadius', 'temperatureScale', 'locale', 'backgroundImage', 'additionalProperties']) delete out[k];
    return out;
  };

  // Windows PowerShell 5.1 sometimes writes a list as {"value": [...], "Count": n}.
  core.unwrap = function (v) {
    if (v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.value) && typeof v.Count === 'number') return v.value;
    return v;
  };

  core.itemsOf = function (page) {
    const p = core.unwrap(page);
    if (Array.isArray(p)) return p;
    if (p && typeof p === 'object') {
      const items = core.unwrap(p.items);
      if (Array.isArray(items)) return items;
    }
    return [];
  };

  core.kindOfItem = function (x) {
    if (!x || typeof x !== 'object') return null;
    if (typeof x.deviceId === 'string') return 'devices';
    if (typeof x.roomId === 'string') return 'rooms';
    if (typeof x.sceneId === 'string') return 'scenes';
    if (typeof x.id === 'string' && Array.isArray(core.unwrap(x.actions))) return 'rules';
    if (typeof x.locationId === 'string' && typeof x.name === 'string') return 'locations';
    return null;
  };

  const ID = { locations: 'locationId', rooms: 'roomId', devices: 'deviceId', scenes: 'sceneId', rules: 'id' };

  core.empty = () => ({ locations: [], rooms: [], devices: [], scenes: [], rules: [] });

  // Sort any pile of SmartThings answers into the five lists, once each.
  core.fromPages = function (pages) {
    const out = core.empty();
    const seen = new Set();
    for (const page of core.unwrap(pages) || []) {
      for (const item of core.itemsOf(page)) {
        const kind = core.kindOfItem(item);
        if (!kind) continue;
        const key = kind + ':' + item[ID[kind]];
        if (seen.has(key)) continue;
        seen.add(key);
        out[kind].push(kind === 'locations' ? core.slimLocation(item) : item);
      }
    }
    return out;
  };

  core.record = function (parts, savedAt, problems) {
    const p = Object.assign(core.empty(), parts || {});
    return {
      about: 'Your SmartThings setup, saved with Done With SmartThings: https://lifeboatlabs.github.io/done-with-smartthings/',
      version: core.VERSION,
      savedAt: savedAt,
      locations: p.locations.map(core.slimLocation),
      rooms: p.rooms, devices: p.devices, scenes: p.scenes, rules: p.rules,
      problems: problems || [],
    };
  };

  // A file saved by this page, or by the Windows or Mac commands ({"pages": [...]}).
  core.readFile = function (text) {
    let data;
    try {
      data = JSON.parse(String(text || '').replace(/^﻿/, ''));
    } catch (err) {
      throw new Error('That file isn’t a saved SmartThings setup. Pick the file called smartthings-setup.json.');
    }
    data = core.unwrap(data);
    let parts;
    let savedAt = null;
    let problems = [];
    if (data && Array.isArray(core.unwrap(data.pages))) {
      parts = core.fromPages(core.unwrap(data.pages));
    } else if (data && Array.isArray(data.devices)) {
      parts = core.fromPages([data.locations || [], data.rooms || [], data.devices, data.scenes || [], data.rules || []]);
      savedAt = typeof data.savedAt === 'string' ? data.savedAt : null;
      problems = Array.isArray(data.problems) ? data.problems.filter((x) => typeof x === 'string') : [];
    } else {
      parts = core.fromPages([data]);
    }
    if (!parts.devices.length && !parts.locations.length) {
      throw new Error('That file has no SmartThings devices in it. If you used the Windows or Mac commands, check the token was right and run them again.');
    }
    return core.record(parts, savedAt, problems);
  };

  // Only ever follow SmartThings' own next-page links.
  core.nextUrl = function (page) {
    const href = page && page._links && page._links.next && page._links.next.href;
    return typeof href === 'string' && href.startsWith(core.API + '/') ? href : null;
  };

  // ---------- asking SmartThings ----------

  core.problemText = function (status, what) {
    if (status === 401) return 'SmartThings didn’t accept the token. Check you copied all of it, and that it’s less than 24 hours old.';
    if (status === 403) return `SmartThings said this token can’t see your ${what}. Make a new token and tick the boxes that list and see Devices, Locations, Scenes and Rules. If you did, SmartThings may now need its paid plan for this.`;
    if (status === 429) return 'SmartThings says there have been too many requests. Wait a minute, then try again.';
    return `SmartThings didn’t answer properly (error ${status}). Wait a minute, then try again.`;
  };

  // fetchJson(url) resolves to the parsed answer, or rejects with { status } or a TypeError when
  // the browser couldn't reach SmartThings at all. progress(text) says what's happening.
  core.readAll = async function (fetchJson, progress) {
    const say = progress || (() => {});
    const problems = [];
    say('Reading your homes…');
    const locPage = await fetchJson(core.API + '/locations');
    const locations = core.itemsOf(locPage);
    say('Reading your devices…');
    const devices = [];
    let url = core.API + '/devices';
    for (let n = 0; url && n < core.MAX_PAGES; n++) {
      const page = await fetchJson(url);
      devices.push(...core.itemsOf(page));
      say(`Reading your devices… ${devices.length} so far`);
      url = core.nextUrl(page);
    }
    const pages = [locPage, { items: devices }];
    const optional = async (path, what) => {
      try {
        pages.push(await fetchJson(core.API + path));
      } catch (err) {
        if (err instanceof TypeError || !err || !err.status || err.status === 401) throw err;
        const text = `Couldn’t read your ${what}: ` + core.problemText(err.status, what);
        if (!problems.includes(text)) problems.push(text);
      }
    };
    for (const l of locations) {
      const id = encodeURIComponent(l.locationId);
      say(`Reading rooms, scenes and routines in ${l.name || 'your home'}…`);
      await optional(`/locations/${id}/rooms`, 'rooms');
      await optional(`/scenes?locationId=${id}`, 'scenes');
      await optional(`/rules?locationId=${id}`, 'routines');
    }
    return { parts: core.fromPages(pages), problems };
  };

  // ---------- what the page shows ----------

  const byName = (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true });

  core.view = function (record) {
    const roomsById = new Map(record.rooms.map((r) => [r.roomId, r]));
    const homes = new Map(record.locations.map((l) => [l.locationId, { id: l.locationId, name: l.name || 'Home', rooms: new Map(), scenes: [], rules: [] }]));
    const homeFor = (id) => {
      if (!homes.has(id)) homes.set(id, { id, name: 'Another home', rooms: new Map(), scenes: [], rules: [] });
      return homes.get(id);
    };
    for (const r of record.rooms) homeFor(r.locationId).rooms.set(r.roomId, { name: r.name || 'Unnamed room', devices: [] });
    for (const d of record.devices) {
      const room = d.roomId && roomsById.get(d.roomId);
      const home = homeFor(d.locationId || (room && room.locationId) || '?');
      const key = room ? room.roomId : 'none';
      if (!home.rooms.has(key)) home.rooms.set(key, { name: 'Not in a room', devices: [] });
      home.rooms.get(key).devices.push({
        name: core.deviceName(d), how: core.connection(d), brand: core.brandOf(d), model: core.modelOf(d), address: core.addressOf(d),
      });
    }
    for (const s of record.scenes) homeFor(s.locationId || '?').scenes.push(s.sceneName || 'Unnamed scene');
    const firstHome = record.locations[0] ? record.locations[0].locationId : '?';
    for (const r of record.rules) homeFor(r.locationId || firstHome).rules.push(r.name || 'Unnamed routine');
    const list = [...homes.values()].map((h) => {
      const rooms = [...h.rooms.values()].sort((a, b) => (a.name === 'Not in a room') - (b.name === 'Not in a room') || byName(a, b));
      for (const r of rooms) r.devices.sort(byName);
      return { name: h.name, rooms, scenes: h.scenes.sort(), rules: h.rules.sort() };
    }).filter((h) => h.rooms.length || h.scenes.length || h.rules.length);
    return {
      homes: list,
      counts: { homes: list.length, rooms: record.rooms.length, devices: record.devices.length, scenes: record.scenes.length, rules: record.rules.length },
    };
  };

  // ---------- the files ----------

  // Spreadsheets run cells that start with = + - or @ as formulas; a leading ' stops that.
  core.cell = function (value) {
    let s = value == null ? '' : String(value);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };

  core.CSV_HEAD = ['Home', 'Room', 'Device', 'Connects through', 'Brand', 'Model', 'Zigbee address', 'Z-Wave node', 'SmartThings device ID', 'Added'];

  core.csv = function (record) {
    const homeName = new Map(record.locations.map((l) => [l.locationId, l.name || 'Home']));
    const roomById = new Map(record.rooms.map((r) => [r.roomId, r]));
    const rows = record.devices.map((d) => {
      const room = d.roomId && roomById.get(d.roomId);
      return {
        home: homeName.get(d.locationId) || '', room: room ? room.name : '', name: core.deviceName(d),
        cells: [core.connection(d).text, core.brandOf(d), core.modelOf(d),
          d.zigbee && d.zigbee.eui ? core.formatEui(d.zigbee.eui) : '', d.zwave && d.zwave.networkId ? d.zwave.networkId : '',
          d.deviceId, typeof d.createTime === 'string' ? d.createTime.slice(0, 10) : ''],
      };
    });
    rows.sort((a, b) => a.home.localeCompare(b.home) || (a.room === '') - (b.room === '') || a.room.localeCompare(b.room) || a.name.localeCompare(b.name));
    const lines = [core.CSV_HEAD.map(core.cell).join(',')];
    for (const r of rows) lines.push([r.home, r.room || 'Not in a room', r.name, ...r.cells].map(core.cell).join(','));
    return '﻿' + lines.join('\r\n') + '\r\n'; // the mark tells Excel it's UTF-8
  };

  core.json = (record) => JSON.stringify(record, null, 2) + '\n';

  core.fileName = function (savedAt, ext) {
    const day = typeof savedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(savedAt) ? savedAt.slice(0, 10) : 'saved';
    return `smartthings-setup-${day}.${ext}`;
  };

  // ---------- when the browser isn't allowed to ask SmartThings ----------
  // The same requests, run on your own computer. Each asks for the token rather than having it
  // pasted into the command, so it isn't kept in the command history.

  core.WINDOWS = [
    '& {',
    "  $t = Read-Host 'Paste your SmartThings token, then press Enter'",
    '  $h = @{ Authorization = "Bearer $t" }',
    "  $a = 'https://api.smartthings.com/v1'",
    '  $pages = New-Object System.Collections.ArrayList',
    '  $loc = Invoke-RestMethod "$a/locations" -Headers $h -UseBasicParsing',
    '  [void]$pages.Add($loc)',
    '  foreach ($l in $loc.items) {',
    '    $id = $l.locationId',
    '    foreach ($p in "locations/$id/rooms", "scenes?locationId=$id", "rules?locationId=$id") {',
    '      try { [void]$pages.Add((Invoke-RestMethod "$a/$p" -Headers $h -UseBasicParsing)) } catch { Write-Host "Couldn\'t read $p" }',
    '    }',
    '  }',
    '  $u = "$a/devices"; $n = 0',
    '  while ($u -and $n -lt 100) { $r = Invoke-RestMethod $u -Headers $h -UseBasicParsing; [void]$pages.Add($r); $u = $r._links.next.href; $n++ }',
    "  $f = Join-Path ([Environment]::GetFolderPath('Desktop')) 'smartthings-setup.json'",
    '  ConvertTo-Json -InputObject @{ pages = $pages } -Depth 50 -Compress | Out-File $f -Encoding utf8',
    "  Write-Host 'Saved to your Desktop: smartthings-setup.json'",
    '}',
  ].join('\n');

  // Wrapped in { } so the shell reads it all before running it: otherwise, on shells without
  // bracketed paste, "read" would take the next pasted line as the token.
  core.MAC = [
    '{',
    "  printf 'Paste your SmartThings token, then press Enter: '; read -rs t; echo",
    '  a=https://api.smartthings.com/v1; f="$HOME/Desktop/smartthings-setup.json"',
    '  get() { curl -sS -f -H "Authorization: Bearer $t" "$1" || echo \'{}\'; }',
    '  loc=$(get "$a/locations")',
    "  { printf '{\"pages\":[%s' \"$loc\"",
    "    for id in $(printf '%s' \"$loc\" | grep -o '\"locationId\": *\"[^\"]*\"' | cut -d'\"' -f4 | sort -u); do",
    '      for p in "locations/$id/rooms" "scenes?locationId=$id" "rules?locationId=$id"; do printf \',%s\' "$(get "$a/$p")"; done',
    '    done',
    '    u="$a/devices"; n=0',
    '    while [ -n "$u" ] && [ $n -lt 100 ]; do',
    '      page=$(get "$u"); printf \',%s\' "$page"; n=$((n+1))',
    "      u=$(printf '%s' \"$page\" | grep -o '\"next\": *{ *\"href\": *\"[^\"]*\"' | grep -o 'https*://[^\"]*')",
    '    done',
    "    printf ']}'",
    '  } > "$f" && echo "Saved to your Desktop: smartthings-setup.json"',
    '}',
  ].join('\n');

  if (typeof module === 'object' && module.exports) module.exports = core;
  if (typeof document === 'undefined') return;

  // ---------- the page ----------

  const $ = (sel) => document.querySelector(sel);
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else e.setAttribute(k, v);
    }
    for (const kid of kids) if (kid != null) e.append(kid);
    return e;
  };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : (many || one + 's')}`;
  let current = null;

  function status(text, kind) {
    const s = $('#status');
    s.textContent = text || '';
    s.className = 'status' + (kind ? ' ' + kind : '');
  }

  async function fetchJson(url, token) {
    const res = await fetch(url, { headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' }, cache: 'no-store', credentials: 'omit' });
    if (!res.ok) { const err = new Error('HTTP ' + res.status); err.status = res.status; throw err; }
    return res.json();
  }

  async function save(event) {
    event.preventDefault();
    const input = $('#token');
    const token = input.value.trim().replace(/^Bearer\s+/i, '');
    if (!token) { status('Paste your token first.', 'bad'); input.focus(); return; }
    const button = $('#go');
    button.disabled = true;
    $('#blocked').hidden = true;
    try {
      const { parts, problems } = await core.readAll((url) => fetchJson(url, token), (t) => status(t));
      input.value = '';
      show(core.record(parts, new Date().toISOString(), problems));
      status('');
    } catch (err) {
      if (err instanceof TypeError) {
        status('');
        $('#blocked').hidden = false;
        $('#blocked h2').focus();
      } else {
        status(err && err.status ? core.problemText(err.status, 'devices') : 'Something went wrong. Try again in a minute.', 'bad');
      }
    } finally {
      button.disabled = false;
    }
  }

  function download(text, name, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  function show(record) {
    current = record;
    const v = core.view(record);
    const out = $('#result');
    out.hidden = false;
    $('#summary').textContent = `${plural(v.counts.devices, 'device')} in ${plural(v.counts.rooms, 'room')}, ${plural(v.counts.scenes, 'scene')} and ${plural(v.counts.rules, 'routine')}` +
      (v.counts.homes > 1 ? `, across ${v.counts.homes} homes.` : '.');
    const when = record.savedAt ? new Date(record.savedAt) : null;
    $('#saved-at').textContent = when && !isNaN(when) ? `Saved on ${when.toLocaleString(undefined, { dateStyle: 'long', timeStyle: 'short' })}.` : '';
    const probs = $('#problems');
    probs.replaceChildren(...record.problems.map((p) => el('li', { text: p })));
    probs.hidden = !record.problems.length;
    const plan = $('#plan');
    plan.replaceChildren();
    for (const home of v.homes) {
      const section = el('section', { class: 'home' }, el('h3', { text: home.name }));
      const grid = el('div', { class: 'rooms' });
      for (const room of home.rooms) {
        const list = el('ul');
        for (const d of room.devices) {
          const extra = [d.how.text, [d.brand, d.model].filter(Boolean).join(' '), d.address].filter(Boolean).join(', ');
          list.append(el('li', {}, el('span', { class: 'device', text: d.name }), el('span', { class: 'how', text: extra })));
        }
        grid.append(el('div', { class: 'room' + (room.name === 'Not in a room' ? ' loose' : '') },
          el('h4', { text: room.name }), el('p', { class: 'count', text: plural(room.devices.length, 'device') }), list));
      }
      section.append(grid);
      const extras = [];
      if (home.scenes.length) extras.push(el('div', { class: 'extra' }, el('h4', { text: 'Scenes' }), el('ul', {}, ...home.scenes.map((s) => el('li', { text: s })))));
      extras.push(el('div', { class: 'extra' }, el('h4', { text: 'Routines' }),
        home.rules.length ? el('ul', {}, ...home.rules.map((s) => el('li', { text: s }))) : null,
        el('p', { class: 'note', text: home.rules.length
          ? 'If a routine you made is missing here, SmartThings didn’t share it: note it down from the app.'
          : 'SmartThings didn’t share any routines. Note yours down from the app.' })));
      section.append(el('div', { class: 'extras' }, ...extras));
      plan.append(section);
    }
    $('#result h2').focus();
  }

  async function openFile(file) {
    if (!file) return;
    try {
      show(core.readFile(await file.text()));
      status('');
    } catch (err) {
      status(err.message, 'bad');
    }
  }

  async function copy(button) {
    const pre = document.getElementById(button.dataset.copy);
    try {
      await navigator.clipboard.writeText(pre.textContent);
      button.textContent = 'Copied';
    } catch (err) {
      const range = document.createRange();
      range.selectNodeContents(pre);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      button.textContent = 'Selected: press Ctrl+C';
    }
    setTimeout(() => { button.textContent = 'Copy'; }, 2500);
  }

  function start() {
    $('#windows-cmd').textContent = core.WINDOWS;
    $('#mac-cmd').textContent = core.MAC;
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    if (/mac/i.test(platform) || /Macintosh/.test(navigator.userAgent)) $('#mac').open = true; else $('#windows').open = true;
    $('#form').addEventListener('submit', save);
    $('#csv').addEventListener('click', () => current && download(core.csv(current), core.fileName(current.savedAt, 'csv'), 'text/csv;charset=utf-8'));
    $('#json').addEventListener('click', () => current && download(core.json(current), core.fileName(current.savedAt, 'json'), 'application/json'));
    $('#print').addEventListener('click', () => window.print());
    for (const b of document.querySelectorAll('button[data-copy]')) b.addEventListener('click', () => copy(b));
    for (const input of document.querySelectorAll('input[type=file]')) input.addEventListener('change', () => openFile(input.files[0]));
    const drop = $('#drop');
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('over'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); openFile(e.dataTransfer.files[0]); });
    window.saveYourSetup = { core, show, get record() { return current; } };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
