// Running Milestone 2: อัปโหลดภาพ, OCR, parser, หน้าตรวจ, การแยกข้อมูลระหว่างบัญชี
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const sharp = require('sharp');

const storage = path.join(os.tmpdir(), `running-test-${process.pid}`);
process.env.RUNNING_STORAGE_DIR = storage;
const { startApp } = require('./helpers');
const ocr = require('../src/modules/running/services/ocrService');
const norm = require('../src/modules/running/utils/normalization');

let ctx;
let ann;
let bob;

test.before(async () => {
  ctx = await startApp();
  ann = await ctx.account('imp_ann');
  bob = await ctx.account('imp_bob');
});
test.after(async () => {
  await ocr.shutdown();
  await ctx.stop();
  await fs.rm(storage, { recursive: true, force: true });
});

const png = (color = '#222') => sharp({ create: { width: 300, height: 200, channels: 3, background: color } }).png().toBuffer();

async function send(user, method, path_, body, type, { csrf = true } = {}) {
  const headers = { 'X-Forwarded-For': '198.51.100.200' };
  if (user.client.state.cookie) headers.Cookie = user.client.state.cookie;
  if (type) headers['Content-Type'] = type;
  if (csrf && method !== 'GET') headers['X-CSRF-Token'] = user.client.state.csrf;
  const response = await fetch(`${ctx.base}/api${path_}`, { method, headers, body });
  const buffer = Buffer.from(await response.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buffer.toString()); } catch { /* ภาพ */ }
  return { status: response.status, body: json, raw: buffer, headers: response.headers };
}
const upload = (user, data, importId, type = 'image/png') => send(user, 'POST', `/running/uploads${importId ? `?import_id=${importId}` : ''}`, data, type);
const runOcr = (user, id) => user.client.request('POST', '/running/ocr', { import_id: id });
const filesOnDisk = async () => (await fs.readdir(storage).catch(() => [])).filter((n) => n !== '_lang');

const SAMPLE = [
  '2026-12-24 06:30', 'Distance 5.02 km', 'Duration 00:31:05', "Avg pace 6'11\"/km",
  'Avg heart rate 152 bpm', 'Max heart rate 171 bpm', 'Avg cadence 168 spm', 'Calories 352 kcal',
  'VO2max 46', 'Aerobic training effect 3.4',
];
const asLines = (rows, confidence = 95) => rows.map((text) => ({ text, confidence }));
const fake = (rows, confidence = 95) => async () => ({ text: rows.join('\n'), confidence, lines: asLines(rows, confidence) });

// ---------- parser ----------
test('parser: อ่านค่าครบและแปลงเป็นหน่วยกลาง', () => {
  const { fields } = norm.parseScreenshot(asLines(SAMPLE), 95);
  assert.equal(fields.activity_date.value, '2026-12-24');
  assert.equal(fields.start_time.value, '06:30:00');
  assert.equal(fields.distance_m.value, 5020);
  assert.equal(fields.duration_s.value, 1865);
  assert.equal(fields.avg_pace_s_km.value, 371);
  assert.equal(fields.avg_hr.value, 152);
  assert.equal(fields.max_hr.value, 171);
  assert.equal(fields.avg_cadence.value, 168);
  assert.equal(fields.calories_kcal.value, 352);
  assert.equal(fields.vo2max.value, 46);
  assert.equal(fields.aerobic_te.value, 3.4);
  assert.equal(fields.training_effect, undefined); // Aerobic TE ไม่ถูกนับเป็น Training Effect รวม
  assert.equal(fields.anaerobic_te, undefined);
  assert.equal(fields.distance_m.raw, '5.02 km'); // เก็บค่าดิบ
});

test('parser: ช่องที่ไม่มีในภาพไม่ถูกสร้าง และไม่เดาตัวเลขที่ถูกตัด', () => {
  const { fields } = norm.parseScreenshot(asLines(['Distance', '5.02 km', 'Avg heart rate', "6'11\""]), 90);
  assert.equal(fields.distance_m.value, 5020);
  assert.equal(fields.avg_hr, undefined); // "6" จาก 6'11" ไม่ใช่ HR
  assert.deepEqual(norm.missingFields(fields).includes('avg_hr'), true);
});

test('parser: ตัวเลขอยู่เหนือชื่อช่อง (เลย์เอาต์ Huawei) และ lap', () => {
  const { fields, laps } = norm.parseScreenshot(asLines([
    '152', 'Avg heart rate', '24/12/2026',
    "1 1.00 6:00 6'00\" 148", "2 1.00 6:10 6'10\" 153", '3 9.99 1:00 5\'00"',
  ]), 92);
  assert.equal(fields.avg_hr.value, 152);
  assert.equal(fields.activity_date.value, '2026-12-24');
  assert.equal(laps.length, 2); // แถวที่ pace ไม่สอดคล้องกับระยะ/เวลาถูกทิ้ง
  assert.deepEqual([laps[1].distance_m, laps[1].duration_s, laps[1].pace_s_km, laps[1].avg_hr], [1000, 370, 370, 153]);
});

test('parser: เตือนเมื่อไม่สมเหตุสมผล แต่ไม่แก้ค่า', () => {
  const rows = ['Distance 10.00 km', 'Duration 00:30:00', "Avg pace 7'00\"", 'Avg heart rate 150', 'Max heart rate 120', 'Avg cadence 168'];
  const { fields, laps } = norm.parseScreenshot(asLines(rows, 60), 60);
  const warnings = norm.checkPlausibility(fields, laps, '2026-12-25');
  const codes = warnings.map((w) => `${w.field}:${w.code}`);
  assert.ok(codes.includes('avg_pace_s_km:pace_mismatch'));
  assert.ok(codes.includes('max_hr:hr_order'));
  assert.ok(codes.includes('distance_m:low_confidence'));
  assert.equal(fields.avg_pace_s_km.value, 420); // ค่าเดิมไม่ถูกแก้
  assert.ok(norm.checkPlausibility({ activity_date: { value: '2027-01-01', confidence: 99 } }, [], '2026-12-25').some((w) => w.code === 'future_date'));
});

test('parser: วันที่กำกวมถูกเตือน และ พ.ศ. แปลงเป็น ค.ศ.', () => {
  const a = norm.parseScreenshot(asLines(['03/04/2026']), 90);
  assert.equal(a.fields.activity_date.value, '2026-04-03');
  assert.ok(a.notes.some((n) => n.code === 'date_ambiguous'));
  assert.equal(norm.parseScreenshot(asLines(['2569-12-24']), 90).fields.activity_date.value, '2026-12-24');
  assert.equal(norm.parseScreenshot(asLines(['2026-02-31']), 90).fields.activity_date, undefined);
});

test('parser: รวมหลายภาพของการวิ่งเดียว ใช้ค่าที่ confidence สูงกว่า', () => {
  const one = { imageId: 1, ...norm.parseScreenshot(asLines(['Distance 5.02 km', 'Avg heart rate 150'], 80), 80) };
  const two = { imageId: 2, ...norm.parseScreenshot(asLines(['Distance 5.20 km', 'Max heart rate 171'], 95), 95) };
  const merged = norm.mergeScreenshots([one, two]);
  assert.equal(merged.fields.distance_m.value, 5200);
  assert.equal(merged.fields.avg_hr.image_id, 1);
  assert.equal(merged.fields.max_hr.image_id, 2);
  assert.equal(merged.conflicts.length, 1);
});

// ---------- upload ----------
test('ต้อง login และต้องมี CSRF token', async () => {
  const guest = ctx.browser();
  await guest.request('GET', '/auth/csrf');
  assert.equal((await send({ client: guest }, 'POST', '/running/uploads', await png(), 'image/png')).status, 401);
  assert.equal((await send(ann, 'POST', '/running/uploads', await png(), 'image/png', { csrf: false })).status, 403);
  assert.equal((await guest.request('GET', '/running/imports/1')).status, 401);
});

test('อัปโหลดภาพ: เก็บบนดิสก์ด้วยชื่อสุ่ม ไม่ใช่ใน public และไม่เก็บไบนารีใน DB', async () => {
  const before = (await filesOnDisk()).length;
  const res = await upload(ann, await png());
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.image.mime_type, 'image/png');
  const files = await filesOnDisk();
  assert.equal(files.length, before + 1);
  assert.ok(files.every((n) => /^[a-f0-9]{32}\.(jpg|png|webp)$/.test(n)));
  const [[row]] = await ctx.pool.execute('SELECT file_name FROM running_activity_images WHERE id = ?', [res.body.image.id]);
  assert.ok(files.includes(row.file_name));
  const publicHit = await fetch(`${ctx.base}/${row.file_name}`);
  assert.notEqual(publicHit.headers.get('content-type')?.startsWith('image/'), true);
  const served = await send(ann, 'GET', `/running/images/${res.body.image.id}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get('content-type'), 'image/png');
  assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
});

test('ปฏิเสธไฟล์ที่ไม่ใช่ภาพจริง', async () => {
  const before = (await filesOnDisk()).length;
  const text = Buffer.from('<script>alert(1)</script>'.repeat(10));
  assert.equal((await upload(ann, text, null, 'image/png')).status, 400); // อ้างว่าเป็น png
  assert.equal((await upload(ann, text, null, 'text/html')).status, 415);
  assert.equal((await upload(ann, await png(), null, 'application/octet-stream')).status, 415);
  const gif = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } }).gif().toBuffer();
  assert.equal((await upload(ann, gif, null, 'image/png')).status, 400);
  const truncated = (await png()).subarray(0, 40); // หัวไฟล์ถูกต้องแต่ decode ไม่ได้
  assert.equal((await upload(ann, truncated, null, 'image/png')).status, 400);
  const jpegAsPng = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#fff' } }).jpeg().toBuffer();
  assert.equal((await upload(ann, jpegAsPng, null, 'image/png')).status, 201); // ตัดสินจากเนื้อหา ไม่ใช่ header
  assert.equal((await filesOnDisk()).length, before + 1); // ที่ถูกปฏิเสธไม่ทิ้งไฟล์
});

test('จำกัดขนาดไฟล์และจำนวนภาพต่อการนำเข้า', async () => {
  const big = Buffer.concat([await png(), Buffer.alloc(8 * 1024 * 1024 + 10)]);
  assert.equal((await upload(ann, big)).status, 413);
  const first = await upload(ann, await png());
  for (let i = 1; i < 6; i += 1) assert.equal((await upload(ann, await png(), first.body.import_id)).status, 201);
  const seventh = await upload(ann, await png(), first.body.import_id);
  assert.equal(seventh.status, 400);
  assert.equal((await send(ann, 'DELETE', `/running/imports/${first.body.import_id}`)).status, 204);
});

// ---------- OCR + review ----------
test('OCR: ผลรออยู่ในสถานะ review ไม่ถูกยืนยัน/บันทึกเป็นกิจกรรมเอง และเก็บข้อความต้นฉบับ', async () => {
  ocr.setRecognizer(fake(SAMPLE, 91));
  const [[{ n_before: before }]] = await ctx.pool.execute('SELECT COUNT(*) AS n_before FROM running_activities WHERE user_id = ?', [ann.id]);
  const up = await upload(ann, await png());
  const second = await upload(ann, await png('#333'), up.body.import_id);
  assert.equal(second.body.import_id, up.body.import_id);
  const res = await runOcr(ann, up.body.import_id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const data = res.body.import;
  assert.equal(data.status, 'review');
  assert.equal(data.images.length, 2);
  assert.equal(data.images[0].ocr_text, SAMPLE.join('\n'));
  assert.equal(data.images[0].ocr_confidence, 91);
  assert.equal(data.extracted.fields.distance_m.value, 5020);
  assert.ok(data.extracted.missing.includes('stride_length_cm'));
  assert.equal(data.extracted.fields.stride_length_cm, undefined);
  const [[{ n_after: after }]] = await ctx.pool.execute('SELECT COUNT(*) AS n_after FROM running_activities WHERE user_id = ?', [ann.id]);
  assert.equal(after, before);
  const again = await send(ann, 'GET', `/running/imports/${up.body.import_id}`);
  assert.equal(again.body.import.status, 'review');
  await send(ann, 'DELETE', `/running/imports/${up.body.import_id}`);
});

test('OCR: ภาพที่อ่านไม่ได้เลย → ทุกช่อง missing (null) ไม่เดา, ภาพล้มเหลวทั้งหมด → failed', async () => {
  ocr.setRecognizer(fake(['hello world', 'nothing here'], 40));
  const up = await upload(ann, await png());
  const res = await runOcr(ann, up.body.import_id);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.import.extracted.fields, {});
  assert.equal(res.body.import.extracted.missing.length, norm.ALL_FIELDS.length);

  ocr.setRecognizer(async () => { throw new Error('boom'); });
  const failed = await runOcr(ann, up.body.import_id);
  assert.equal(failed.status, 422);
  const state = await send(ann, 'GET', `/running/imports/${up.body.import_id}`);
  assert.equal(state.body.import.status, 'failed');
  ocr.setRecognizer(fake(SAMPLE)); // ลองใหม่หลัง failed ได้
  assert.equal((await runOcr(ann, up.body.import_id)).status, 200);
  await send(ann, 'DELETE', `/running/imports/${up.body.import_id}`);
});

test('OCR จริง (Tesseract.js) อ่านภาพหน้าจอจำลองโหมดมืดและดึงค่าได้', { timeout: 120000 }, async () => {
  ocr.setRecognizer(null);
  const rows = SAMPLE.slice(0, 8);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="${rows.length * 70 + 40}"><rect width="100%" height="100%" fill="#111"/>${rows.map((r, i) => `<text x="30" y="${70 + i * 70}" font-size="44" font-family="DejaVu Sans, sans-serif" fill="#eee">${r.replace(/"/g, '&quot;')}</text>`).join('')}</svg>`;
  const up = await upload(ann, await sharp(Buffer.from(svg)).png().toBuffer());
  const res = await runOcr(ann, up.body.import_id);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const { fields } = res.body.import.extracted;
  assert.equal(fields.distance_m.value, 5020);
  assert.equal(fields.duration_s.value, 1865);
  assert.equal(fields.avg_hr.value, 152);
  assert.ok(res.body.import.images[0].ocr_confidence > 60);
  await send(ann, 'DELETE', `/running/imports/${up.body.import_id}`);
  ocr.setRecognizer(fake(SAMPLE));
});

// ---------- ยกเลิก/ลบ/แยกบัญชี ----------
test('ยกเลิก: ลบไฟล์และผล OCR; ลบทีละภาพได้; หลังยกเลิกเพิ่ม/อ่านไม่ได้', async () => {
  const up = await upload(ann, await png());
  const extra = await upload(ann, await png('#444'), up.body.import_id);
  const before = (await filesOnDisk()).length;
  assert.equal((await send(ann, 'DELETE', `/running/images/${extra.body.image.id}`)).status, 204);
  assert.equal((await filesOnDisk()).length, before - 1);
  await runOcr(ann, up.body.import_id);
  assert.equal((await send(ann, 'DELETE', `/running/imports/${up.body.import_id}`)).status, 204);
  assert.equal((await filesOnDisk()).length, before - 2);
  const [[state]] = await ctx.pool.execute('SELECT status, extracted FROM running_import_logs WHERE id = ?', [up.body.import_id]);
  assert.deepEqual([state.status, state.extracted], ['cancelled', null]);
  assert.equal((await upload(ann, await png(), up.body.import_id)).status, 409);
  assert.equal((await runOcr(ann, up.body.import_id)).status, 409);
});

test('แยกข้อมูลระหว่างบัญชี: คนอื่นได้ 404 ทุกทาง', async () => {
  const up = await upload(ann, await png());
  const { import_id: id, image } = up.body;
  const files = (await filesOnDisk()).length;
  assert.equal((await send(bob, 'GET', `/running/imports/${id}`)).status, 404);
  assert.equal((await send(bob, 'GET', `/running/images/${image.id}`)).status, 404);
  assert.equal((await send(bob, 'DELETE', `/running/images/${image.id}`)).status, 404);
  assert.equal((await send(bob, 'DELETE', `/running/imports/${id}`)).status, 404);
  assert.equal((await runOcr(bob, id)).status, 404);
  assert.equal((await upload(bob, await png(), id)).status, 404);
  assert.equal((await send(bob, 'GET', '/running/images/abc')).status, 404);
  assert.equal((await send(bob, 'GET', '/running/images/..%2F..%2Fetc%2Fpasswd')).status, 404);
  assert.equal((await filesOnDisk()).length, files); // ไม่มีอะไรถูกลบ/เพิ่ม
  assert.equal((await send(ann, 'GET', `/running/images/${image.id}`)).status, 200);
  await send(ann, 'DELETE', `/running/imports/${id}`);
});

test('ไม่ให้ชื่อไฟล์จากผู้ใช้หรือ path แปลกๆ เข้าถึงดิสก์', () => {
  const images = require('../src/modules/running/services/imageService');
  for (const bad of ['../x.png', 'a/b.png', '..\\x.png', 'abc.png', `${'a'.repeat(32)}.exe`, '']) {
    assert.throws(() => images.filePath(bad), (e) => e.status === 404);
  }
  assert.ok(images.filePath(`${'a'.repeat(32)}.png`).startsWith(images.storageDir()));
});

test('Transaction: อัปโหลดที่ DB ล้มเหลวไม่ทิ้งไฟล์กำพร้า', async () => {
  const up = await upload(ann, await png());
  await send(ann, 'DELETE', `/running/imports/${up.body.import_id}`);
  const before = (await filesOnDisk()).length;
  // import_id ที่ไม่มีอยู่ → ปฏิเสธหลังบันทึกไฟล์แล้ว ต้องลบไฟล์คืน
  assert.equal((await upload(ann, await png(), 999999999)).status, 404);
  assert.equal((await filesOnDisk()).length, before);
});
