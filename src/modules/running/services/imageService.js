// ภาพหน้าจอ: ตรวจเนื้อไฟล์จริง เก็บบนดิสก์นอก public/ ด้วยชื่อสุ่ม (ไม่เก็บไบนารีในฐานข้อมูล)
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');
const HttpError = require('../../../utils/httpError');

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_IMAGES_PER_IMPORT = 6;
const MAX_PIXELS = 50_000_000;
const TYPES = { jpeg: { mime: 'image/jpeg', ext: 'jpg' }, png: { mime: 'image/png', ext: 'png' }, webp: { mime: 'image/webp', ext: 'webp' } };
const FILE_NAME = /^[a-f0-9]{32}\.(jpg|png|webp)$/;

const storageDir = () => path.resolve(process.env.RUNNING_STORAGE_DIR || path.join(__dirname, '../../../../storage/running'));

/** ดูจาก magic bytes ไม่เชื่อ Content-Type หรือนามสกุลที่ผู้ใช้ส่งมา */
function sniff(buffer) {
  if (buffer.length > 12) {
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'jpeg';
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
    if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  }
  return null;
}

/**
 * ตรวจว่าเป็นภาพจริง (decode ได้), หมุนตาม EXIF แล้วเข้ารหัสใหม่ในรูปแบบเดิม
 * ผลพลอยได้: ข้อมูลแฝง เช่น พิกัด GPS ใน EXIF ไม่ถูกเก็บ
 */
async function normalize(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new HttpError(400, 'ไม่พบไฟล์ภาพ');
  if (buffer.length > MAX_IMAGE_BYTES) throw new HttpError(413, 'ไฟล์ใหญ่เกิน 8 MB');
  const kind = sniff(buffer);
  if (!kind) throw new HttpError(400, 'รองรับเฉพาะไฟล์ภาพ JPG, PNG และ WebP');
  try {
    const image = sharp(buffer, { limitInputPixels: MAX_PIXELS, failOn: 'error' }).rotate();
    const meta = await sharp(buffer, { limitInputPixels: MAX_PIXELS }).metadata();
    if (meta.format !== kind) throw new Error('format mismatch');
    const data = await image.toFormat(kind).toBuffer();
    return { data, mime: TYPES[kind].mime, ext: TYPES[kind].ext };
  } catch {
    throw new HttpError(400, 'ไฟล์ภาพเสียหรือไม่ใช่ภาพจริง');
  }
}

async function save(data, ext) {
  const dir = storageDir();
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const name = `${crypto.randomBytes(16).toString('hex')}.${ext}`;
  await fs.writeFile(path.join(dir, name), data, { flag: 'wx', mode: 0o600 });
  return name;
}

/** ชื่อไฟล์มาจากฐานข้อมูลเท่านั้น แต่ตรวจรูปแบบซ้ำเพื่อกัน path traversal */
function filePath(name) {
  if (!FILE_NAME.test(name)) throw new HttpError(404, 'ไม่พบข้อมูล');
  return path.join(storageDir(), name);
}

async function read(name) {
  try {
    return await fs.readFile(filePath(name));
  } catch (error) {
    if (error.code === 'ENOENT') throw new HttpError(404, 'ไม่พบไฟล์ภาพ');
    throw error;
  }
}

async function remove(name) {
  try {
    await fs.unlink(filePath(name));
  } catch (error) {
    if (error.code !== 'ENOENT' && !(error instanceof HttpError)) throw error;
  }
}

/**
 * ภาพสำหรับ OCR: ขยายให้กว้างอย่างน้อย 1600px, ขาวดำ, ปรับ contrast, ลบ noise เบาๆ
 * โหมดมืด (ตัวหนังสือสว่างบนพื้นเข้ม) กลับสีให้เป็นตัวเข้มบนพื้นสว่างซึ่ง Tesseract อ่านแม่นกว่า
 * ไม่ทำ threshold: ทำให้ตัวเลขเส้นบางหายในภาพที่ไล่สี
 */
async function prepareForOcr(buffer) {
  // แยกเป็นหลายรอบ: sharp ทำขั้นตอนใน pipeline เดียวตามลำดับของมันเอง ไม่ใช่ลำดับที่เรียก
  const meta = await sharp(buffer, { limitInputPixels: MAX_PIXELS }).metadata();
  const width = Math.min(Math.max(meta.width ?? 0, 1600), 2400);
  const gray = await sharp(buffer, { limitInputPixels: MAX_PIXELS })
    .rotate().flatten({ background: '#ffffff' }).grayscale()
    .resize({ width, kernel: 'lanczos3' }).png().toBuffer();
  const { channels } = await sharp(gray).stats();
  const dark = channels[0].mean < 110;
  let pipeline = sharp(gray);
  if (dark) pipeline = pipeline.negate();
  const base = await pipeline.png().toBuffer();
  return sharp(base).normalise().sharpen().png().toBuffer();
}

module.exports = {
  MAX_IMAGE_BYTES, MAX_IMAGES_PER_IMPORT, storageDir, sniff, normalize, save, read, remove, filePath, prepareForOcr,
};
