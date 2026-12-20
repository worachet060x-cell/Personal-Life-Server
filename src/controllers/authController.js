const util = require('node:util');
const env = require('../config/env');
const authService = require('../services/authService');
const { COOKIE_NAME, cookieOptions } = require('../config/session');
const { issueCsrfToken } = require('../middleware/csrf');
const validators = require('../utils/validators');
const HttpError = require('../utils/httpError');

/** ออก session id ใหม่ทุกครั้งที่ยืนยันตัวตน (กัน session fixation) */
async function startSession(req, userId) {
  await util.promisify(req.session.regenerate).call(req.session);
  req.session.userId = userId;
  return issueCsrfToken(req.session);
}

async function getCsrf(req, res) {
  // ผู้ที่ยังไม่ login เก็บ session ไว้แค่ 1 ชั่วโมง ไม่ให้ตารางบวมจากคนแปลกหน้า
  if (!req.session.userId) req.session.cookie.maxAge = 60 * 60 * 1000;
  const csrfToken = issueCsrfToken(req.session);
  await util.promisify(req.session.save).call(req.session); // ฐานข้อมูลล่มต้องตอบ 500 ไม่ใช่ token ที่ไม่ได้เก็บ
  res.json({ csrfToken, registrationOpen: env.allowRegistration });
}

async function register(req, res) {
  const user = await authService.createUser(validators.parseRegistration(req.body ?? {}));
  const csrfToken = await startSession(req, user.id);
  res.status(201).json({ user, csrfToken });
}

async function login(req, res) {
  const { identifier, password } = validators.parseLogin(req.body ?? {});
  const user = await authService.verifyCredentials(identifier, password);
  // ข้อความเดียวกันทุกกรณี ไม่บอกว่าผิดที่ชื่อหรือรหัส
  if (!user) throw new HttpError(401, 'ชื่อผู้ใช้/อีเมล หรือรหัสผ่านไม่ถูกต้อง');
  const csrfToken = await startSession(req, user.id);
  res.json({ user, csrfToken });
}

async function logout(req, res) {
  await util.promisify(req.session.destroy).call(req.session);
  res.clearCookie(COOKIE_NAME, cookieOptions);
  res.status(204).end();
}

function me(req, res) {
  res.json({ user: req.user, csrfToken: issueCsrfToken(req.session) });
}

async function changePassword(req, res) {
  const { currentPassword, newPassword } = validators.parsePasswordChange(req.body ?? {});
  const { userId } = req.session;
  await authService.changePassword(userId, currentPassword, newPassword);
  const csrfToken = await startSession(req, userId);
  res.json({ csrfToken });
}

module.exports = { getCsrf, register, login, logout, me, changePassword };
