function apiNotFound(req, res) {
  res.status(404).json({ error: { message: 'ไม่พบ API ที่เรียก' } });
}

// ต้องมี argument ครบ 4 ตัว Express จึงรู้ว่าเป็น error handler
// eslint-disable-next-line no-unused-vars
function errorHandler(error, req, res, next) {
  if (res.headersSent) return next(error);
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  if (status === 500) console.error(error);

  // ส่งข้อความของ error เฉพาะที่เราสร้างเอง (HttpError) ที่เหลือใช้ข้อความกลาง
  const own = status < 500 && error.expose && error.name !== 'SyntaxError' && !error.type;
  const message = own ? error.message : status === 500 ? 'เกิดข้อผิดพลาดภายในระบบ' : 'คำขอไม่ถูกต้อง';
  res.status(status).json({
    error: { message, ...(own && error.code && { code: error.code }), ...(own && error.fields && { fields: error.fields }) },
  });
}

module.exports = { apiNotFound, errorHandler };
