process.env.SESSION_SECRET = 'test-only-secret-0123456789-abcdefghij';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/database');
const { bangkokDate } = require('../src/utils/date');

let server;
let base;

test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  server.close();
  await pool.end();
});

test('GET /api/health ต่อฐานข้อมูลได้จริง', async () => {
  const response = await fetch(`${base}/api/health`);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.database, 'up');
  assert.equal(body.date, bangkokDate());
});

test('มี security headers และไม่บอกว่าใช้ Express', async () => {
  const response = await fetch(`${base}/`);
  assert.equal(response.status, 200);
  assert.ok(response.headers.get('content-security-policy'));
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-powered-by'), null);
});

test('API อื่นต้อง login ก่อน และตอบ error เป็น JSON', async () => {
  const response = await fetch(`${base}/api/nope`);
  assert.equal(response.status, 401);
  assert.ok((await response.json()).error.message);
});

test('JSON ผิดรูปแบบตอบ 400 โดยไม่หลุด stack trace', async () => {
  const response = await fetch(`${base}/api/nope`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{bad',
  });
  assert.equal(response.status, 400);
  assert.doesNotMatch(await response.text(), /SyntaxError|node_modules/);
});

test('หน้าเว็บโหลดไฟล์ที่ต้องใช้ได้', async () => {
  for (const url of ['/js/app.js', '/js/api.js', '/css/main.css', '/vendor/lucide.js']) {
    assert.equal((await fetch(`${base}${url}`)).status, 200, url);
  }
});

test('เปิดไฟล์ .env หรือ source ผ่านเว็บไม่ได้', async () => {
  for (const url of ['/.env', '/src/config/env.js', '/%2e%2e/.env']) {
    const response = await fetch(`${base}${url}`);
    assert.notEqual(response.status, 200, url);
  }
});

test('วันที่ไทยเปลี่ยนวันตอน 17:00 UTC', () => {
  assert.equal(bangkokDate(new Date('2026-12-10T16:59:59Z')), '2026-12-10');
  assert.equal(bangkokDate(new Date('2026-12-10T17:00:00Z')), '2026-12-11');
});
