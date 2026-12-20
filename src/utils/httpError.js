/** error ที่ตั้งใจส่งข้อความกลับให้ผู้ใช้ (fields = ข้อความรายช่องในฟอร์ม) */
class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.expose = true;
  }
}

module.exports = HttpError;
