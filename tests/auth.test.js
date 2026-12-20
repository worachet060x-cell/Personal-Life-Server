// ทดสอบ authentication และการแยกข้อมูล 2 บัญชี กับ server และฐานข้อมูลจริง
// สร้างบัญชีชั่วคราว (ลงท้าย @test.invalid) แล้วลบทิ้งเมื่อจบ
process.env.ALLOW_REGISTRATION = 'true';
process.env.SESSION_SECRET = 'test-only-secret-0123456789-abcdefghij';

const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../src/app');
const env = require('../src/config/env');
const pool = require('../src/config/database');

const run = Date.now().toString(36);
const PASSWORD = 'correct horse battery';
let server;
let base;
let nextIp = 1;

/** จำลองเบราว์เซอร์ 1 เครื่อง: เก็บ cookie, CSRF token และมี IP ของตัวเอง */
function browser({ https = false } = {}) {
  const ip = `203.0.113.${nextIp++}`;
  const state = { cookie: '', csrf: '', setCookie: '' };

  async function request(method, path, body, { csrf = state.csrf } = {}) {
    const headers = { 'X-Forwarded-For': ip };
    if (https) headers['X-Forwarded-Proto'] = 'https';
    if (state.cookie) headers.Cookie = state.cookie;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;

    const response = await fetch(`${base}/api${path}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
    });
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) {
      state.setCookie = setCookie;
      state.cookie = setCookie.split(';')[0];
    }
    const json = response.status === 204 ? null : await response.json();
    if (json?.csrfToken) state.csrf = json.csrfToken;
    return { status: response.status, body: json };
  }

  return { state, request };
}

async function account(name) {
  const client = browser();
  await client.request('GET', '/auth/csrf');
  const credentials = { username: `${name}_${run}`, email: `${name}_${run}@test.invalid`, password: PASSWORD };
  const response = await client.request('POST', '/auth/register', credentials);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return { client, ...credentials, id: response.body.user.id };
}

async function login(identifier, password = PASSWORD, options) {
  const client = browser(options);
  await client.request('GET', '/auth/csrf');
  const response = await client.request('POST', '/auth/login', { identifier, password });
  return { client, response };
}

let alice;
let bob;

test.before(async () => {
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  alice = await account('alice');
  bob = await account('bob');
});

test.after(async () => {
  await pool.execute('DELETE FROM users WHERE email LIKE ?', [`%_${run}@test.invalid`]);
  await pool.execute('DELETE FROM sessions WHERE user_id IS NULL');
  server.close();
  await pool.end();
});

test('เก็บรหัสผ่านเป็น bcrypt hash และสมัครซ้ำไม่ได้', async () => {
  const [[row]] = await pool.execute('SELECT password_hash FROM users WHERE id = ?', [alice.id]);
  assert.match(row.password_hash, /^\$2b\$12\$/);

  const client = browser();
  await client.request('GET', '/auth/csrf');
  const duplicate = await client.request('POST', '/auth/register', {
    username: alice.username.toUpperCase(), email: `other_${run}@test.invalid`, password: PASSWORD,
  });
  assert.equal(duplicate.status, 409);
  const weak = await client.request('POST', '/auth/register', { username: 'a@b', email: 'x', password: 'short' });
  assert.equal(weak.status, 400);
  assert.deepEqual(Object.keys(weak.body.error.fields).sort(), ['email', 'password', 'username']);
});

test('ปิดรับสมัครแล้วเรียก register ตรงๆ ก็ไม่ได้', async () => {
  env.allowRegistration = false;
  try {
    const client = browser();
    const { body } = await client.request('GET', '/auth/csrf');
    assert.equal(body.registrationOpen, false);
    const response = await client.request('POST', '/auth/register', {
      username: `eve_${run}`, email: `eve_${run}@test.invalid`, password: PASSWORD,
    });
    assert.equal(response.status, 403);
  } finally {
    env.allowRegistration = true;
  }
});

test('login ได้ทั้ง username และ email, ผิดแล้วข้อความเหมือนกัน', async () => {
  for (const identifier of [alice.username, alice.email.toUpperCase()]) {
    assert.equal((await login(identifier)).response.body.user.id, alice.id);
  }
  const wrongPassword = (await login(alice.username, 'wrong password!!')).response;
  const noSuchUser = (await login(`nobody_${run}`)).response;
  const injection = (await login("' OR '1'='1", "' OR '1'='1")).response;
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(noSuchUser, wrongPassword);
  assert.equal(injection.status, 401);
});

test('cookie เป็น HttpOnly + SameSite และเป็น Secure เมื่อเข้าผ่าน https', async () => {
  const overHttp = (await login(alice.username)).client.state.setCookie;
  assert.match(overHttp, /^sf\.sid=/);
  assert.match(overHttp, /HttpOnly/);
  assert.match(overHttp, /SameSite=Lax/);
  assert.doesNotMatch(overHttp, /Secure/);

  const overHttps = (await login(alice.username, PASSWORD, { https: true })).client.state.setCookie;
  assert.match(overHttps, /Secure/);
});

test('session ก่อน login อายุสั้น หลัง login อายุ 7 วัน', async () => {
  const hoursLeft = async (client) => {
    const sid = decodeURIComponent(client.state.cookie.split('=')[1]).slice(2).split('.')[0];
    const [[row]] = await pool.execute('SELECT expires_at FROM sessions WHERE sid = ?', [sid]);
    return Math.round((row.expires_at - Date.now()) / 3600000);
  };
  const client = browser();
  await client.request('GET', '/auth/csrf');
  assert.equal(await hoursLeft(client), 1);
  await client.request('POST', '/auth/login', { identifier: alice.username, password: PASSWORD });
  assert.equal(await hoursLeft(client), 168);
});

test('session id เปลี่ยนหลัง login (กัน session fixation)', async () => {
  const client = browser();
  await client.request('GET', '/auth/csrf');
  const before = client.state.cookie;
  const oldCsrf = client.state.csrf;
  await client.request('POST', '/auth/login', { identifier: alice.username, password: PASSWORD });
  assert.notEqual(client.state.cookie, before);
  assert.notEqual(client.state.csrf, oldCsrf);

  const attacker = browser();
  attacker.state.cookie = before;
  assert.equal((await attacker.request('GET', '/auth/me')).status, 401);
});

test('ยังไม่ login เรียก API ส่วนตัวไม่ได้', async () => {
  const client = browser();
  for (const path of ['/auth/me', '/profile', '/anything-else']) {
    assert.equal((await client.request('GET', path)).status, 401, path);
  }
  client.state.cookie = 'sf.sid=s%3Aforged.signature';
  assert.equal((await client.request('GET', '/profile')).status, 401);
});

test('ไม่มีหรือใช้ CSRF token ของคนอื่น แก้ข้อมูลไม่ได้', async () => {
  for (const csrf of ['', bob.client.state.csrf]) {
    const response = await alice.client.request('PUT', '/profile', { full_name: 'hacked' }, { csrf });
    assert.equal(response.status, 403);
    assert.equal(response.body.error.code, 'CSRF');
  }
  const loginWithoutToken = await browser().request('POST', '/auth/login', { identifier: alice.username, password: PASSWORD });
  assert.equal(loginWithoutToken.status, 403);
});

test('สองบัญชีเห็นและแก้ได้เฉพาะข้อมูลตัวเอง แม้แอบส่ง user_id', async () => {
  const save = (who, data) => who.client.request('PUT', '/profile', data);
  assert.equal((await save(alice, { full_name: 'อลิซ ทดสอบ', current_weight_kg: 55.5, height_cm: '165' })).status, 200);
  assert.equal((await save(bob, { full_name: 'บ๊อบ', current_weight_kg: 70 })).status, 200);

  // bob พยายามเขียนทับของ alice
  const attack = await bob.client.request('PUT', `/profile?user_id=${alice.id}`, {
    user_id: alice.id, userId: alice.id, full_name: 'ยึดแล้ว', current_weight_kg: 99,
  });
  assert.equal(attack.status, 200);

  const mine = (await alice.client.request('GET', `/profile?user_id=${bob.id}`)).body.profile;
  assert.equal(mine.full_name, 'อลิซ ทดสอบ');
  assert.equal(mine.current_weight_kg, 55.5);
  assert.equal(mine.height_cm, 165);
  assert.equal((await bob.client.request('GET', '/profile')).body.profile.full_name, 'ยึดแล้ว');

  const [rows] = await pool.execute('SELECT user_id, weight_kg FROM body_metrics WHERE user_id IN (?, ?) ORDER BY user_id', [alice.id, bob.id]);
  assert.deepEqual(rows.map((r) => [r.user_id, Number(r.weight_kg)]), [[alice.id, 55.5], [bob.id, 99]]);
});

test('profile ตรวจค่าผิด และล้างค่าได้โดยช่องอื่นไม่หาย', async () => {
  const bad = await alice.client.request('PUT', '/profile', {
    gender: 'x', date_of_birth: '2000-02-30', height_cm: -1, current_weight_kg: 'abc', full_name: { a: 1 },
  });
  assert.equal(bad.status, 400);
  assert.equal(Object.keys(bad.body.error.fields).length, 5);

  await alice.client.request('PUT', '/profile', { date_of_birth: '1998-05-20', gender: 'female' });
  const cleared = await alice.client.request('PUT', '/profile', { height_cm: '' });
  assert.equal(cleared.body.profile.height_cm, null);
  assert.equal(cleared.body.profile.date_of_birth, '1998-05-20');
  assert.equal(cleared.body.profile.full_name, 'อลิซ ทดสอบ');
});

test('logout แล้ว cookie เดิมใช้ไม่ได้ และไม่กระทบอีกบัญชี', async () => {
  const { client } = await login(alice.username);
  const stolen = browser();
  stolen.state.cookie = client.state.cookie;

  assert.equal((await client.request('POST', '/auth/logout')).status, 204);
  assert.equal((await stolen.request('GET', '/auth/me')).status, 401);
  assert.equal((await bob.client.request('GET', '/auth/me')).status, 200);
});

test('เปลี่ยนรหัสผ่าน: อุปกรณ์อื่นหลุด เครื่องนี้ยังอยู่ รหัสเก่าใช้ไม่ได้', async () => {
  const user = await account('carol');
  const other = (await login(user.username)).client;

  const wrong = await user.client.request('PUT', '/auth/password', { currentPassword: 'nope nope nope', newPassword: 'brand new password' });
  assert.equal(wrong.status, 400);

  const changed = await user.client.request('PUT', '/auth/password', { currentPassword: PASSWORD, newPassword: 'brand new password' });
  assert.equal(changed.status, 200);
  assert.equal((await user.client.request('GET', '/auth/me')).status, 200);
  assert.equal((await other.request('GET', '/auth/me')).status, 401);
  assert.equal((await login(user.username)).response.status, 401);
  assert.equal((await login(user.username, 'brand new password')).response.status, 200);
});

test('เดารหัสผ่านซ้ำๆ ถูกบล็อก', async () => {
  const client = browser();
  await client.request('GET', '/auth/csrf');
  const statuses = [];
  for (let i = 0; i < 11; i += 1) {
    const response = await client.request('POST', '/auth/login', { identifier: `victim_${run}`, password: 'guess guess' });
    statuses.push(response.status);
  }
  assert.deepEqual(statuses, [...Array(10).fill(401), 429]);
});
