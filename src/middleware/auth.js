const HttpError = require('../utils/httpError');
const env = require('../config/env');
const authService = require('../services/authService');

// อ่านสถานะจากฐานข้อมูลทุกครั้ง บัญชีที่ถูกปิดหรือลบจึงใช้ต่อไม่ได้ทันที
async function requireAuth(req, res, next) {
  const user = req.session.userId && await authService.findUser(req.session.userId);
  if (!user) throw new HttpError(401, 'กรุณาเข้าสู่ระบบ');
  req.user = user;
  // รหัสที่ผู้ดูแลตั้งให้ใช้ได้แค่เปลี่ยนรหัสใหม่ ยังเข้าข้อมูลไม่ได้
  const allowed = ['/auth/me', '/auth/logout', '/auth/password'];
  if (user.must_change_password && !allowed.includes(req.path)) {
    const error = new HttpError(403, 'กรุณาตั้งรหัสผ่านใหม่ก่อนใช้งาน');
    error.code = 'PASSWORD_CHANGE';
    throw error;
  }
  next();
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') throw new HttpError(403, 'เฉพาะผู้ดูแลระบบ');
  next();
}

function requireRegistrationOpen(req, res, next) {
  if (!env.allowRegistration) throw new HttpError(403, 'ระบบปิดรับสมัครบัญชีใหม่');
  next();
}

module.exports = { requireAuth, requireAdmin, requireRegistrationOpen };
