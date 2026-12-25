const imports = require('../services/importService');
const HttpError = require('../../../utils/httpError');
const { parseId } = require('../../../utils/validators');

const userOf = (req) => req.session.userId;

module.exports = {
  /** ส่งไฟล์ภาพดิบเป็น body (Content-Type เป็น image/*) ?import_id= เพื่อเพิ่มภาพเข้าการนำเข้าเดิม */
  async upload(req, res) {
    if (!Buffer.isBuffer(req.body) || !req.body.length) {
      throw new HttpError(415, 'รองรับเฉพาะไฟล์ภาพ JPG, PNG และ WebP');
    }
    const importId = req.query.import_id === undefined ? null : parseId(String(req.query.import_id));
    res.status(201).json(await imports.addImage(userOf(req), importId, req.body));
  },
  async runOcr(req, res) {
    const id = Number(req.body?.import_id);
    if (!Number.isInteger(id) || id < 1) throw new HttpError(400, 'ไม่พบรหัสการนำเข้า');
    res.json({ import: await imports.runOcr(userOf(req), id) });
  },
  async getImport(req, res) {
    res.json({ import: await imports.getImport(userOf(req), parseId(req.params.id)) });
  },
  async cancelImport(req, res) {
    await imports.cancelImport(userOf(req), parseId(req.params.id));
    res.status(204).end();
  },
  async getImage(req, res) {
    const { data, mime } = await imports.getImageFile(userOf(req), parseId(req.params.id));
    res.set({ 'Content-Type': mime, 'Content-Disposition': 'inline', 'Cache-Control': 'private, no-store' }).send(data);
  },
  async removeImage(req, res) {
    await imports.removeImage(userOf(req), parseId(req.params.id));
    res.status(204).end();
  },
};
