// CSRF แบบ synchronizer token: token เก็บใน session และต้องส่งกลับใน header X-CSRF-Token
const crypto = require('node:crypto');
const HttpError = require('../utils/httpError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function issueCsrfToken(session) {
  session.csrfToken ||= crypto.randomBytes(32).toString('base64url');
  return session.csrfToken;
}

function verifyCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const expected = Buffer.from(req.session.csrfToken || '');
  const received = Buffer.from(req.get('X-CSRF-Token') || '');
  if (!expected.length || expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    const error = new HttpError(403, 'คำขอหมดอายุ กรุณาลองอีกครั้ง');
    error.code = 'CSRF';
    throw error;
  }
  return next();
}

module.exports = { issueCsrfToken, verifyCsrf };
