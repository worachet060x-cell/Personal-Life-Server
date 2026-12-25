// OCR ในเครื่อง (Tesseract.js) ไม่ส่งภาพออกอินเทอร์เน็ต ไฟล์ภาษามาจากแพ็กเกจ @tesseract.js-data
const fs = require('node:fs/promises');
const path = require('node:path');
const { createWorker } = require('tesseract.js');
const { storageDir } = require('./imageService');

const TIMEOUT_MS = 120_000;
// eng = ค่าเริ่มต้น (Huawei Health ใช้ชื่อช่องภาษาอังกฤษ) ตั้ง RUNNING_OCR_LANGS=eng+tha ถ้าเครื่องโทรศัพท์เป็นภาษาไทย
const languages = () => (process.env.RUNNING_OCR_LANGS || 'eng').split('+').filter((l) => /^(eng|tha)$/.test(l));

let worker = null;
let workerLangs = '';
let queue = Promise.resolve();
let override = null; // ใช้ในเทสต์

/** รวมไฟล์ภาษาจากแพ็กเกจเข้าโฟลเดอร์เดียว (tesseract.js ใช้ langPath เดียว) */
async function languageDir(langs) {
  const dir = path.join(storageDir(), '_lang');
  await fs.mkdir(dir, { recursive: true });
  for (const lang of langs) {
    const target = path.join(dir, `${lang}.traineddata.gz`);
    try {
      await fs.access(target);
    } catch {
      const pkg = path.dirname(require.resolve(`@tesseract.js-data/${lang}/package.json`));
      await fs.copyFile(path.join(pkg, '4.0.0_best_int', `${lang}.traineddata.gz`), target);
    }
  }
  return dir;
}

async function getWorker() {
  const langs = languages();
  const key = langs.join('+') || 'eng';
  if (worker && workerLangs === key) return worker;
  if (worker) await worker.terminate();
  const langPath = await languageDir(langs.length ? langs : ['eng']);
  worker = await createWorker(key, 1, { langPath, gzip: true, cacheMethod: 'none' });
  workerLangs = key;
  return worker;
}

function withTimeout(promise) {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('OCR timeout')), TIMEOUT_MS); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function runTesseract(image) {
  const { data } = await (await getWorker()).recognize(image, {}, { blocks: true });
  const lines = [];
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) lines.push({ text: line.text, confidence: line.confidence });
    }
  }
  if (!lines.length && data.text) lines.push(...data.text.split('\n').map((text) => ({ text, confidence: data.confidence })));
  return { text: data.text ?? '', confidence: data.confidence ?? null, lines };
}

/** ทีละภาพ (เครื่องส่วนตัว RAM จำกัด) ถ้าภาพหนึ่งค้างหรือพัง worker จะถูกสร้างใหม่ครั้งถัดไป */
function recognize(image) {
  const task = queue.then(async () => {
    if (override) return override(image);
    try {
      return await withTimeout(runTesseract(image));
    } catch (error) {
      if (worker) { const old = worker; worker = null; old.terminate().catch(() => {}); }
      throw error;
    }
  });
  queue = task.catch(() => {});
  return task;
}

async function shutdown() {
  await queue;
  if (worker) { await worker.terminate(); worker = null; }
}

/** เทสต์ใช้แทน OCR จริงด้วยฟังก์ชัน (image) => { text, confidence, lines } ส่ง null เพื่อกลับไปใช้ของจริง */
function setRecognizer(fn) { override = fn; }

module.exports = { recognize, shutdown, setRecognizer };
