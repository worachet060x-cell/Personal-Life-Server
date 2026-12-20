// ทดสอบระบบผู้ดูแล: สิทธิ์ การเพิ่มสมาชิก ปิดบัญชี และรีเซ็ตรหัสผ่าน
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp, PASSWORD } = require('./helpers');
const { bangkokDate } = require('../src/utils/date');

let ctx;
let admin;
let member;

test.before(async () => {
  ctx = await startApp();
  admin = await ctx.account('boss', { admin: true });
  member = await ctx.account('member');
});
test.after(() => ctx.stop());

const newMember = (name, extra = {}) => ({ username: ctx.name(name), email: ctx.email(name), password: PASSWORD, ...extra });

test('สมาชิกธรรมดาเรียก API ผู้ดูแลไม่ได้', async () => {
  const calls = [
    ['GET', '/admin/users'],
    ['POST', '/admin/users', newMember('sneak')],
    ['PUT', `/admin/users/${admin.id}/password`, { password: 'taken over now' }],
    ['PUT', `/admin/users/${admin.id}/active`, { is_active: false }],
  ];
  for (const [method, path, body] of calls) {
    assert.equal((await member.client.request(method, path, body)).status, 403, `${method} ${path}`);
  }
  assert.equal((await ctx.login(admin.username)).response.status, 200);
  assert.equal((await ctx.login(ctx.name('sneak'))).response.status, 401);
});

test('ผู้ดูแลเพิ่มสมาชิกได้ สมาชิกใหม่ login ได้ และตั้ง role เองไม่ได้', async () => {
  const created = await admin.client.request('POST', '/admin/users', newMember('new', { full_name: 'สมาชิกใหม่', role: 'admin', is_active: false }));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.user.role, 'member');
  assert.equal(created.body.user.is_active, true);
  assert.equal(created.body.user.full_name, 'สมาชิกใหม่');

  const { response, client } = await ctx.login(ctx.name('new'));
  assert.equal(response.status, 200);
  assert.equal(response.body.user.must_change_password, true);
  assert.equal((await client.request('GET', '/profile')).status, 403);
  await client.request('PUT', '/auth/password', { currentPassword: PASSWORD, newPassword: 'a brand new pass 1' });
  assert.equal((await client.request('GET', '/profile')).body.profile.full_name, 'สมาชิกใหม่');

  assert.equal((await admin.client.request('POST', '/admin/users', newMember('new'))).status, 409);
  const bad = await admin.client.request('POST', '/admin/users', { username: 'a', email: 'x', password: '1', full_name: 'ก'.repeat(101) });
  assert.equal(bad.status, 400);
  assert.deepEqual(Object.keys(bad.body.error.fields).sort(), ['email', 'full_name', 'password', 'username']);
});

test('รายชื่อสมาชิกมีเฉพาะข้อมูลบัญชี ไม่มีรหัสหรือข้อมูลสุขภาพ', async () => {
  await member.client.request('PUT', '/profile', { height_cm: 170, current_weight_kg: 60 });
  const { body } = await admin.client.request('GET', '/admin/users');
  const row = body.users.find((u) => u.id === member.id);
  assert.deepEqual(Object.keys(row).sort(), ['created_at', 'email', 'full_name', 'id', 'is_active', 'role', 'username']);
});

test('ปิดบัญชีแล้วหลุดทันที login ไม่ได้ เปิดใหม่แล้วข้อมูลยังอยู่', async () => {
  const victim = await ctx.account('off');
  const saved = await victim.client.request('POST', '/water-logs', { amount_ml: 250, log_date: bangkokDate() });
  assert.equal(saved.status, 201);

  assert.equal((await admin.client.request('PUT', `/admin/users/${victim.id}/active`, { is_active: false })).status, 200);
  assert.equal((await victim.client.request('GET', '/auth/me')).status, 401);
  const blocked = (await ctx.login(victim.username)).response;
  assert.deepEqual(blocked, (await ctx.login(victim.username, 'wrong password!!')).response);

  await admin.client.request('PUT', `/admin/users/${victim.id}/active`, { is_active: true });
  const { client } = await ctx.login(victim.username);
  assert.equal((await client.request('GET', '/water-logs')).body.total_ml, 250);
});

test('session ที่ค้างของบัญชีที่ถูกปิดใช้ไม่ได้ แม้ยังไม่ถูกลบ', async () => {
  const stale = await ctx.account('stale');
  await ctx.pool.execute('UPDATE users SET is_active = 0 WHERE id = ?', [stale.id]);
  assert.equal((await stale.client.request('GET', '/dashboard')).status, 401);
});

test('รีเซ็ตรหัสผ่านสมาชิก: รหัสเก่าใช้ไม่ได้ และ session เดิมหลุด', async () => {
  const target = await ctx.account('forgot');
  const reset = await admin.client.request('PUT', `/admin/users/${target.id}/password`, { password: 'temporary pass 99' });
  assert.equal(reset.status, 204);
  assert.equal((await target.client.request('GET', '/auth/me')).status, 401);
  assert.equal((await ctx.login(target.username)).response.status, 401);
  assert.equal((await ctx.login(target.username, 'temporary pass 99')).response.status, 200);
  assert.equal((await admin.client.request('PUT', `/admin/users/${target.id}/password`, { password: 'short' })).status, 400);
});

test('ผู้ดูแลปิดหรือรีเซ็ตบัญชีตัวเองจากหน้านี้ไม่ได้ และ id ที่ไม่มีตอบ 404', async () => {
  const self = `/admin/users/${admin.id}`;
  assert.equal((await admin.client.request('PUT', `${self}/active`, { is_active: false })).status, 400);
  assert.equal((await admin.client.request('PUT', `${self}/password`, { password: 'another password' })).status, 400);
  assert.equal((await admin.client.request('PUT', '/admin/users/999999999/active', { is_active: false })).status, 404);
  assert.equal((await admin.client.request('PUT', `/admin/users/${member.id}/active`, { is_active: 'false' })).status, 400);
});

test('ถูกถอดสิทธิ์ผู้ดูแลแล้วมีผลทันที', async () => {
  const temp = await ctx.account('temp', { admin: true });
  assert.equal((await temp.client.request('GET', '/admin/users')).status, 200);
  await ctx.pool.execute("UPDATE users SET role = 'member' WHERE id = ?", [temp.id]);
  assert.equal((await temp.client.request('GET', '/admin/users')).status, 403);
});

test('รหัสที่ผู้ดูแลตั้งให้ ต้องเปลี่ยนก่อนเข้าข้อมูลได้ และผู้ดูแลรีเซ็ตผู้ดูแลอื่นไม่ได้', async () => {
  const target = await ctx.account('mustchange');
  await admin.client.request('PUT', `/admin/users/${target.id}/password`, { password: 'temporary pass 99' });
  const { client, response } = await ctx.login(target.username, 'temporary pass 99');
  assert.equal(response.body.user.must_change_password, true);
  const blocked = await client.request('GET', '/body-metrics');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error.code, 'PASSWORD_CHANGE');
  assert.equal((await client.request('PUT', '/auth/password', { currentPassword: 'temporary pass 99', newPassword: 'my own new pass 1' })).status, 200);
  assert.equal((await client.request('GET', '/body-metrics')).status, 200);

  const other = await ctx.account('boss2', { admin: true });
  assert.equal((await admin.client.request('PUT', `/admin/users/${other.id}/password`, { password: 'takeover pass 12' })).status, 403);
  assert.equal((await admin.client.request('PUT', `/admin/users/${other.id}/active`, { is_active: false })).status, 403);
});

test('ช่องตัวเลขว่างไม่กลายเป็น 0 และ limiter ไม่ถูกเลี่ยงด้วยตัวอักษรมีเครื่องหมาย', async () => {
  const user = await ctx.account('blank');
  assert.equal((await user.client.request('POST', '/foods', { name: 'x', serving_unit: 'g', serving_size: 1, calories_kcal: ' ' })).status, 400);
  const guest = ctx.browser();
  await guest.request('GET', '/auth/csrf');
  const statuses = [];
  for (let i = 0; i < 32; i += 1) {
    const variant = i % 2 ? 'ñobody' : 'nobody';
    statuses.push((await guest.request('POST', '/auth/login', { identifier: `${variant}_x`, password: 'guess guess' })).status);
  }
  assert.ok(statuses.includes(429));
});
