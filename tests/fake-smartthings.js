// A pretend SmartThings API for the save page's tests, answering from tests/fixtures/smartthings.
// answer(url, authorization, opts) -> { status, body }. opts.forbid: parts that answer 403
// ('rooms', 'scenes', 'rules'); opts.base: rewrite SmartThings' own address in next-page links.
'use strict';
const fs = require('fs');
const http = require('http');
const path = require('path');

const DIR = path.join(__dirname, 'fixtures', 'smartthings');
const TOKEN = 'test-token';
const API = 'https://api.smartthings.com/v1';

function file(name, base) {
  const p = path.join(DIR, name);
  if (!fs.existsSync(p)) return null;
  let text = fs.readFileSync(p, 'utf8');
  if (base) text = text.split(API).join(base);
  return JSON.parse(text);
}

function answer(url, authorization, opts = {}) {
  if (authorization !== 'Bearer ' + TOKEN) return { status: 401, body: { error: { code: 'UnauthorizedError', message: 'Unauthorized' } } };
  const u = new URL(url, 'http://x');
  const p = u.pathname.replace(/^.*\/v1/, '');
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
  const body = name && file(name, opts.base);
  return body ? { status: 200, body } : { status: 404, body: { error: { code: 'NotFoundError' } } };
}

// A real HTTP server, for running the Windows and Mac commands against.
function serve(opts = {}) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const base = `http://127.0.0.1:${server.address().port}/v1`;
      const a = answer(req.url, req.headers.authorization, Object.assign({ base }, opts));
      res.writeHead(a.status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(a.body));
    });
    server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/v1` }));
  });
}

module.exports = { answer, serve, TOKEN, API, DIR };
