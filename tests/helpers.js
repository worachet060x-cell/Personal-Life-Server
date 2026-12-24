// ของใช้ร่วมของเทสต์: เปิด server จริง, จำลองเบราว์เซอร์, สร้างบัญชีชั่วคราว (@test.invalid)
process.env.ALLOW_REGISTRATION = 'true';
process.env.SESSION_SECRET = 'test-only-secret-0123456789-abcdefghij';

const assert = require('node:assert/strict');
const app = require('../src/app');
const pool = require('../src/config/database');

const PASSWORD = 'correct horse battery';

async function startApp() {
  const run = Date.now().toString(36);
  let nextIp = 1;
  let server;
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  const base = `http://127.0.0.1:${server.address().port}`;

  function browser() {
    const ip = `198.51.100.${nextIp++}`;
    const state = { cookie: '', csrf: '' };

    async function request(method, path, body, { raw, csrf = state.csrf } = {}) {
      const headers = { 'X-Forwarded-For': ip };
      if (state.cookie) headers.Cookie = state.cookie;
      if (body !== undefined || raw !== undefined) headers['Content-Type'] = 'application/json';
      if (method !== 'GET' && csrf) headers['X-CSRF-Token'] = csrf;

      const response = await fetch(`${base}/api${path}`, {
        method, headers, body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
      const setCookie = response.headers.get('set-cookie');
      if (setCookie) state.cookie = setCookie.split(';')[0];
      const text = await response.text();
      const json = text ? JSON.parse(text) : null;
      if (json?.csrfToken) state.csrf = json.csrfToken;
      return { status: response.status, body: json };
    }
    return { state, request };
  }

  const name = (prefix) => `${prefix}_${run}`;
  const email = (prefix) => `${prefix}_${run}@test.invalid`;

  async function account(prefix, { admin = false } = {}) {
    const client = browser();
    await client.request('GET', '/auth/csrf');
    const response = await client.request('POST', '/auth/register', {
      username: name(prefix), email: email(prefix), password: PASSWORD,
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const { id } = response.body.user;
    if (admin) await pool.execute("UPDATE users SET role = 'admin' WHERE id = ?", [id]);
    return { client, id, username: name(prefix) };
  }

  async function login(identifier, password = PASSWORD) {
    const client = browser();
    await client.request('GET', '/auth/csrf');
    const response = await client.request('POST', '/auth/login', { identifier, password });
    return { client, response };
  }

  async function stop() {
    try {
      await pool.execute('DELETE FROM users WHERE email LIKE ?', [`%\\_${run}@test.invalid`]);
      await pool.execute('DELETE FROM sessions WHERE user_id IS NULL');
    } finally {
      server.close();
      await pool.end();
    }
  }

  return { base, pool, browser, account, login, name, email, stop };
}

module.exports = { startApp, PASSWORD };
