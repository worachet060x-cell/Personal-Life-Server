// การนำเข้าจากภาพ: อัปโหลด → OCR → รอผู้ใช้ตรวจ (ยังไม่ใช่กิจกรรมจนกว่าจะยืนยันใน Milestone 3)
// ทุก query ผูก user_id จาก session; ของคนอื่น = 404
const pool = require('../../../config/database');
const HttpError = require('../../../utils/httpError');
const { bangkokDate } = require('../../../utils/date');
const images = require('./imageService');
const ocr = require('./ocrService');
const norm = require('../utils/normalization');

const EDITABLE = ['uploaded', 'review', 'failed'];
const STALE_PROCESSING_MIN = 5;
const MAX_OCR_TEXT = 20000;

const notFound = () => new HttpError(404, 'ไม่พบข้อมูล');

async function ownedImport(db, userId, id, { lock = false } = {}) {
  const [[row]] = await db.execute(
    `SELECT id, status, extracted, error_message, created_at, updated_at FROM running_import_logs
     WHERE id = ? AND user_id = ?${lock ? ' FOR UPDATE' : ''}`,
    [id, userId],
  );
  if (!row) throw notFound();
  return row;
}

/** รับภาพหนึ่งไฟล์ ถ้าไม่ระบุ importId จะเริ่มการนำเข้าใหม่ */
async function addImage(userId, importId, buffer) {
  const { data, mime, ext } = await images.normalize(buffer);
  const name = await images.save(data, ext);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    let id = importId;
    if (id === null) {
      const [created] = await connection.execute('INSERT INTO running_import_logs (user_id) VALUES (?)', [userId]);
      id = created.insertId;
    } else {
      const row = await ownedImport(connection, userId, id, { lock: true });
      if (!EDITABLE.includes(row.status)) throw new HttpError(409, 'การนำเข้านี้เพิ่มภาพไม่ได้แล้ว');
      const [[{ total }]] = await connection.execute('SELECT COUNT(*) AS total FROM running_activity_images WHERE import_id = ?', [id]);
      if (total >= images.MAX_IMAGES_PER_IMPORT) throw new HttpError(400, `ใส่ภาพได้ไม่เกิน ${images.MAX_IMAGES_PER_IMPORT} ภาพต่อการวิ่งหนึ่งครั้ง`);
      // ภาพใหม่ทำให้ผลเดิมล้าสมัย: กลับไปสถานะ uploaded แต่เก็บ extracted เดิมไว้จนกว่าจะรัน OCR ใหม่
      await connection.execute("UPDATE running_import_logs SET status = 'uploaded' WHERE id = ?", [id]);
    }
    const [inserted] = await connection.execute(
      'INSERT INTO running_activity_images (user_id, import_id, file_name, mime_type, size_bytes) VALUES (?, ?, ?, ?, ?)',
      [userId, id, name, mime, data.length],
    );
    await connection.commit();
    return { import_id: id, image: { id: inserted.insertId, mime_type: mime, size_bytes: data.length } };
  } catch (error) {
    await connection.rollback();
    await images.remove(name); // ไม่ทิ้งไฟล์กำพร้า
    throw error;
  } finally {
    connection.release();
  }
}

const parseJson = (text) => {
  try { return text ? JSON.parse(text) : null; } catch { return null; }
};

async function getImport(userId, id) {
  const row = await ownedImport(pool, userId, id);
  const [imageRows] = await pool.execute(
    `SELECT id, mime_type, size_bytes, ocr_text, ocr_confidence FROM running_activity_images
     WHERE import_id = ? AND user_id = ? ORDER BY id`,
    [id, userId],
  );
  return {
    id: row.id,
    status: row.status,
    error_message: row.error_message,
    extracted: parseJson(row.extracted),
    images: imageRows.map((image) => ({
      id: image.id,
      mime_type: image.mime_type,
      size_bytes: image.size_bytes,
      ocr_text: image.ocr_text,
      ocr_confidence: image.ocr_confidence === null ? null : Number(image.ocr_confidence),
    })),
  };
}

async function getImageFile(userId, imageId) {
  const [[row]] = await pool.execute(
    'SELECT file_name, mime_type FROM running_activity_images WHERE id = ? AND user_id = ?',
    [imageId, userId],
  );
  if (!row) throw notFound();
  return { data: await images.read(row.file_name), mime: row.mime_type };
}

async function removeImage(userId, imageId) {
  const [[row]] = await pool.execute(
    `SELECT i.file_name, l.status FROM running_activity_images i
     JOIN running_import_logs l ON l.id = i.import_id
     WHERE i.id = ? AND i.user_id = ?`,
    [imageId, userId],
  );
  if (!row) throw notFound();
  if (!EDITABLE.includes(row.status)) throw new HttpError(409, 'ลบภาพของการนำเข้านี้ไม่ได้แล้ว');
  await pool.execute('DELETE FROM running_activity_images WHERE id = ? AND user_id = ?', [imageId, userId]);
  await images.remove(row.file_name);
}

/** ยกเลิก: ลบภาพและผล OCR ทั้งหมด เหลือแค่ log ว่าเคยยกเลิก (ไม่แตะกิจกรรมที่ยืนยันแล้ว) */
async function cancelImport(userId, id) {
  const row = await ownedImport(pool, userId, id);
  if (row.status === 'confirmed') throw new HttpError(409, 'การนำเข้านี้ยืนยันแล้ว ยกเลิกไม่ได้');
  if (row.status === 'processing') throw new HttpError(409, 'กำลังอ่านภาพอยู่ ลองอีกครั้งในอีกสักครู่');
  const [files] = await pool.execute('SELECT file_name FROM running_activity_images WHERE import_id = ? AND user_id = ?', [id, userId]);
  await pool.execute('DELETE FROM running_activity_images WHERE import_id = ? AND user_id = ?', [id, userId]);
  await pool.execute("UPDATE running_import_logs SET status = 'cancelled', extracted = NULL, error_message = NULL WHERE id = ? AND user_id = ?", [id, userId]);
  await Promise.all(files.map((file) => images.remove(file.file_name)));
}

/** จองงาน OCR แบบ atomic: คนละคำขอพร้อมกันจะไม่อ่านซ้ำ */
async function claim(userId, id) {
  await ownedImport(pool, userId, id); // 404 ถ้าไม่ใช่ของเรา
  const [result] = await pool.execute(
    `UPDATE running_import_logs SET status = 'processing', error_message = NULL
     WHERE id = ? AND user_id = ?
       AND (status IN ('uploaded','review','failed')
            OR (status = 'processing' AND updated_at < NOW() - INTERVAL ${STALE_PROCESSING_MIN} MINUTE))`,
    [id, userId],
  );
  if (!result.affectedRows) {
    const row = await ownedImport(pool, userId, id);
    throw new HttpError(409, row.status === 'processing' ? 'กำลังอ่านภาพอยู่แล้ว' : 'การนำเข้านี้อ่านใหม่ไม่ได้แล้ว');
  }
}

async function runOcr(userId, id) {
  await claim(userId, id);
  try {
    const [rows] = await pool.execute(
      'SELECT id, file_name FROM running_activity_images WHERE import_id = ? AND user_id = ? ORDER BY id',
      [id, userId],
    );
    if (!rows.length) throw new HttpError(400, 'ยังไม่มีภาพในการนำเข้านี้');

    const parsed = [];
    const failures = [];
    for (const image of rows) {
      try {
        const prepared = await images.prepareForOcr(await images.read(image.file_name));
        const result = await ocr.recognize(prepared); // ภาพที่เตรียมอยู่ในหน่วยความจำ ไม่มีไฟล์ชั่วคราวให้ลบ
        await pool.execute(
          'UPDATE running_activity_images SET ocr_text = ?, ocr_confidence = ? WHERE id = ? AND user_id = ?',
          [(result.text ?? '').slice(0, MAX_OCR_TEXT), result.confidence === null ? null : Math.round(result.confidence * 100) / 100, image.id, userId],
        );
        parsed.push({ imageId: image.id, confidence: result.confidence, ...norm.parseScreenshot(result.lines, result.confidence) });
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) throw error;
        failures.push(image.id);
      }
    }
    if (!parsed.length) throw new HttpError(422, 'อ่านข้อความจากภาพไม่สำเร็จ ลองใช้ภาพที่ชัดขึ้น หรือกรอกข้อมูลเอง');

    const merged = norm.mergeScreenshots(parsed);
    const warnings = [
      ...norm.checkPlausibility(merged.fields, merged.laps, bangkokDate()),
      ...parsed.flatMap((p) => p.notes),
      ...merged.conflicts.map((c) => ({ field: c.key, code: 'image_conflict', message: 'ภาพต่างกันอ่านค่าไม่ตรงกัน ระบบใช้ค่าที่ OCR มั่นใจกว่า กรุณาตรวจ' })),
      ...failures.map((imageId) => ({ field: null, code: 'image_failed', message: `อ่านภาพ #${imageId} ไม่สำเร็จ`, image_id: imageId })),
    ];
    const extracted = {
      fields: merged.fields,
      laps: merged.laps,
      missing: norm.missingFields(merged.fields),
      warnings,
      low_confidence_below: norm.LOW_CONFIDENCE,
    };
    // เก็บเฉพาะผลที่ OCR อ่านได้ ไม่ยืนยันให้อัตโนมัติ
    await pool.execute(
      "UPDATE running_import_logs SET status = 'review', extracted = ?, error_message = NULL WHERE id = ? AND user_id = ?",
      [JSON.stringify(extracted), id, userId],
    );
    return getImport(userId, id);
  } catch (error) {
    const message = error instanceof HttpError ? error.message : 'ระบบอ่านภาพขัดข้อง';
    await pool.execute(
      "UPDATE running_import_logs SET status = 'failed', error_message = ? WHERE id = ? AND user_id = ?",
      [message.slice(0, 300), id, userId],
    );
    if (error instanceof HttpError) throw error;
    console.error('running OCR failed:', error.message); // ไม่ log เนื้อหาในภาพ
    throw new HttpError(422, 'ระบบอ่านภาพขัดข้อง ลองอีกครั้ง หรือกรอกข้อมูลเอง');
  }
}

module.exports = { addImage, getImport, getImageFile, removeImage, cancelImport, runOcr };
