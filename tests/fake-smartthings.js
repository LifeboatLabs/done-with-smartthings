// A pretend SmartThings API for the save page's tests, answering from tests/fixtures/smartthings.
// answer(url, authorization, opts) -> { status, body }.
//   opts.forbid: parts that answer 403 ('rooms', 'scenes', 'rules').
//   opts.host: where the next-page links point instead of https://api.smartthings.com.
//   opts.next: how the next-page link is written: 'absolute' (the default, https://host/v1/devices?page=1),
//              'relative' (/v1/devices?page=1) or 'nov1' (https://host/devices?page=1).
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');

const DIR = path.join(__dirname, 'fixtures', 'smartthings');
const TOKEN = 'test-token';
const HOST = 'https://api.smartthings.com';
const API = HOST + '/v1';

function file(name, opts) {
  const p = path.join(DIR, name);
  if (!fs.existsSync(p)) return null;
  let text = fs.readFileSync(p, 'utf8');
  const host = opts.host || HOST;
  const next = { relative: '/v1/devices', nov1: host + '/devices' }[opts.next] || host + '/v1/devices';
  text = text.split(API + '/devices').join(next).split(HOST).join(host);
  return JSON.parse(text);
}

function answer(url, authorization, opts = {}) {
  if (authorization !== 'Bearer ' + TOKEN) return { status: 401, body: { error: { code: 'UnauthorizedError', message: 'Unauthorized' } } };
  const u = new URL(url, 'http://x');
  const p = u.pathname.replace(/^\/v1(?=\/)/, '');
  const forbid = opts.forbid || [];
  let m;
  let name = null;
  let part = null;
  if (p === '/locations') name = 'locations.json';
  else if ((m = p.match(/^\/locations\/([^/]+)\/rooms$/))) { name = `rooms-${m[1]}.json`; part = 'rooms'; }
  else if (p === '/devices') name = `devices-${u.searchParams.get('page') || 0}.json`;
  else if (p === '/scenes') { name = `scenes-${u.searchParams.get('locationId')}.json`; part = 'scenes'; }
  else if (p === '/rules') { name = `rules-${u.searchParams.get('locationId')}.json`; part = 'rules'; }
  if (part && forbid.includes(part)) return { status: 403, body: { error: { code: 'ForbiddenError', message: 'Forbidden' } } };
  const body = name && file(name, opts);
  return body ? { status: 200, body } : { status: 404, body: { error: { code: 'NotFoundError' } } };
}

// A real HTTP server, for running the Mac commands against. Resolves to { server, host }.
function serve(opts = {}) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const host = `http://127.0.0.1:${server.address().port}`;
      const a = answer(req.url, req.headers.authorization, Object.assign({ host }, opts));
      res.writeHead(a.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(a.body));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, host: `http://127.0.0.1:${server.address().port}` }));
  });
}

module.exports = { answer, serve, TOKEN, HOST, API, DIR };
