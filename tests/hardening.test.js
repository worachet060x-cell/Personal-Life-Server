// Phase 6: กวาดทุก endpoint จาก router จริง (เพิ่ม route ใหม่แล้วถูกตรวจเองอัตโนมัติ)
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');
const router = require('../src/routes');

const ROUTES = router.stack
  .filter((layer) => layer.route)
  .flatMap((layer) => Object.keys(layer.route.methods).map((m) => [m.toUpperCase(), layer.route.path]));
const PUBLIC = new Set(['GET /health', 'GET /auth/csrf', 'POST /auth/register', 'POST /auth/login']);
const PRIVATE = ROUTES.filter(([method, path]) => !PUBLIC.has(`${method} ${path}`));

let ctx;
test.before(async () => { ctx = await startApp(); });
test.after(() => ctx.stop());

test('ทุก endpoint ส่วนตัวต้อง login และคำขอที่แก้ข้อมูลต้องมี CSRF token', async () => {
  assert.ok(PRIVATE.length > 25, `พบ route ${PRIVATE.length}`);
  const guest = ctx.browser();
  await guest.request('GET', '/auth/csrf');
  const user = await ctx.account('csrf');

  for (const [method, path] of PRIVATE) {
    const url = path.replace(':id', '1');
    const anonymous = await guest.request(method, url, method === 'GET' ? undefined : {});
    assert.equal(anonymous.status, 401, `${method} ${path}`);
    if (method !== 'GET') {
      const forged = await user.client.request(method, url, {}, { csrf: '' });
      assert.equal(forged.status, 403, `${method} ${path}`);
    }
  }
});

test('ข้อมูลแปลกๆ ทุก endpoint ต้องไม่ทำให้ server error และไม่หลุดรายละเอียดภายใน', async () => {
  const admin = await ctx.account('fuzz', { admin: true });
  const values = [null, '', -1, 1e308, 'x'.repeat(5000), "'; DROP TABLE users; --", true, [], [1, 2], { a: 1 }, '9999-99-99', '𠮷😀'];
  const names = ['id', 'date', 'from', 'to', 'q', 'filter', 'username', 'email', 'password', 'full_name', 'gender',
    'date_of_birth', 'height_cm', 'current_weight_kg', 'currentPassword', 'newPassword', 'name', 'food_name',
    'serving_size', 'serving_unit', 'calories_kcal', 'protein_g', 'carbs_g', 'fat_g', 'quantity', 'meal_type',
    'log_date', 'food_item_id', 'save_to_my_foods', 'amount_ml', 'water_ml', 'measurement_date', 'weight_kg',
    'notes', 'is_active', 'user_id', '__proto__', 'constructor'];
  const ids = ['abc', '-1', '0', '1.5', '99999999999999999999', '%27%20OR%201%3D1'];

  const check = (response, label) => {
    assert.ok(response.status < 500, `${label} -> ${response.status}`);
    assert.doesNotMatch(JSON.stringify(response.body ?? ''), /node_modules|\bat \/|ER_[A-Z_]+|SELECT |password_hash/, label);
  };

  let calls = 0;
  for (const [method, path] of PRIVATE) {
    // logout และเปลี่ยนรหัสทำให้ session หาย / ติด rate limit จึงทดสอบแยกใน auth.test.js
    if (path === '/auth/logout' || path === '/auth/password') continue;
    for (const id of path.includes(':id') ? ids : ['']) {
      const url = path.replace(':id', id);
      if (method === 'GET') {
        for (const value of ['', 'abc', '9999-99-99', "'", 'x'.repeat(500)]) {
          const query = ['date', 'from', 'to', 'q', 'filter'].map((k) => `${k}=${encodeURIComponent(value)}`).join('&');
          check(await admin.client.request(method, `${url}?${query}&date=1`), `${method} ${url} ${value.slice(0, 10)}`);
          calls += 1;
        }
      } else {
        // ใส่ค่าชนิดเดียวกันทุกช่อง และเลื่อนชนิดทีละช่อง
        for (let shift = 0; shift < values.length; shift += 4) {
          const body = Object.fromEntries(names.map((key, i) => [key, values[(i + shift) % values.length]]));
          check(await admin.client.request(method, url, body), `${method} ${url} #${shift}`);
          calls += 1;
        }
      }
    }
  }
  assert.ok(calls > 150, String(calls));
});

test('JSON เสีย ใหญ่เกิน หรือ path ไม่มี ตอบข้อความกลาง', async () => {
  const user = await ctx.account('json');
  const broken = await user.client.request('POST', '/water-logs', undefined, { raw: '{"amount_ml":' });
  assert.equal(broken.status, 400);
  assert.equal(broken.body.error.message, 'คำขอไม่ถูกต้อง');
  const huge = await user.client.request('POST', '/water-logs', { notes: 'x'.repeat(200000) });
  assert.equal(huge.status, 413);
  assert.equal((await user.client.request('GET', '/nope')).status, 404);
});
