// อัปโหลดภาพหน้าจอ (เลือกไฟล์/ลากวาง/พรีวิว/ลบ) → OCR → หน้าตรวจ (review.js)
import { api } from '../../api.js';
import { $, el, icons, num } from '../../ui.js';
import { showReview, hideReview } from './review.js';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_FILES = 6;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];

let selected = []; // { id, file, type, preview }
let busy = false;
let nextId = 1;

const message = (text) => { $('#run-up-message').textContent = text || ''; };

/** ดูชนิดไฟล์จากเนื้อหาจริง ไม่เชื่อนามสกุล/ชนิดที่เบราว์เซอร์แจ้ง (server ตรวจซ้ำอีกชั้น) */
async function sniff(file) {
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const ascii = (from, to) => String.fromCharCode(...bytes.slice(from, to));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes[0] === 0x89 && ascii(1, 4) === 'PNG') return 'image/png';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

const readPreview = (file) => new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result); // data: URL (CSP ไม่อนุญาต blob:)
  reader.onerror = () => resolve('');
  reader.readAsDataURL(file);
});

const size = (bytes) => (bytes >= 1024 * 1024 ? `${num(bytes / 1024 / 1024)} MB` : `${num(Math.ceil(bytes / 1024))} KB`);

function renderPreviews() {
  $('#run-previews').replaceChildren(...selected.map((item) => el('li', { class: 'run-preview' },
    el('img', { src: item.preview, alt: `ภาพที่เลือก: ${item.file.name}` }),
    el('div', { class: 'grow' },
      el('strong', { class: 'run-name' }, item.file.name),
      el('span', { class: 'muted block' }, size(item.file.size))),
    el('button', {
      type: 'button', class: 'icon', title: 'เอาภาพนี้ออก', 'aria-label': `เอาภาพ ${item.file.name} ออก`,
      disabled: busy,
      onclick: () => { selected = selected.filter((entry) => entry.id !== item.id); message(''); renderPreviews(); },
    }, el('i', { 'data-lucide': 'x' })))));
  $('#run-start').disabled = busy || !selected.length;
  $('#run-clear').disabled = busy || !selected.length;
  icons();
}

async function addFiles(files) {
  message('');
  const problems = [];
  for (const file of files) {
    if (selected.length >= MAX_FILES) { problems.push(`เลือกได้ไม่เกิน ${MAX_FILES} ภาพ`); break; }
    if (file.size > MAX_BYTES) { problems.push(`${file.name}: ไฟล์ใหญ่เกิน 8 MB`); continue; }
    const type = await sniff(file);
    if (!type || !TYPES.includes(type)) { problems.push(`${file.name}: ไม่ใช่ไฟล์ภาพ JPG, PNG หรือ WebP`); continue; }
    selected.push({ id: nextId++, file, type, preview: await readPreview(file) });
  }
  if (problems.length) message([...new Set(problems)].join(' · '));
  renderPreviews();
}

function setProgress(percent, text) {
  $('#run-progress').hidden = percent === null;
  if (percent === null) return;
  const bar = $('#run-progress-bar');
  if (percent < 0) bar.removeAttribute('value'); else bar.value = percent;
  $('#run-progress-text').textContent = text;
}

function setBusy(value) {
  busy = value;
  $('#run-files').disabled = value;
  renderPreviews();
}

async function start() {
  if (busy || !selected.length) return;
  message('');
  setBusy(true);
  let importId = null;
  try {
    for (const [index, item] of selected.entries()) {
      setProgress(Math.round((index / selected.length) * 50), `กำลังอัปโหลดภาพ ${index + 1}/${selected.length}`);
      const query = importId === null ? '' : `?import_id=${importId}`;
      const result = await api('POST', `/running/uploads${query}`, new Blob([item.file], { type: item.type }));
      importId = result.import_id;
    }
    setProgress(-1, 'กำลังอ่านข้อความจากภาพ (ภาพละประมาณ 5–30 วินาที)…');
    const { import: data } = await api('POST', '/running/ocr', { import_id: importId });
    selected = [];
    setProgress(null);
    $('#run-up-step').hidden = true;
    showReview(data, { onDone: reset, onChange: (next) => showReview(next, { onDone: reset }) });
  } catch (error) {
    setProgress(null);
    message(error.message);
    // อัปโหลดไม่สำเร็จกลางทาง: ล้างการนำเข้าที่ค้าง ภาพที่เลือกยังอยู่ ลองใหม่ได้
    if (importId !== null && error.status !== 404) await api('DELETE', `/running/imports/${importId}`).catch(() => {});
  } finally {
    setBusy(false);
  }
}

function reset() {
  selected = [];
  message('');
  setProgress(null);
  hideReview();
  $('#run-up-step').hidden = false;
  renderPreviews();
}

export function showRunningUpload() {
  if (!busy && $('#run-review-step').hidden) reset();
  icons();
}

const input = $('#run-files');
input.addEventListener('change', async () => {
  await addFiles([...input.files]);
  input.value = ''; // เลือกไฟล์เดิมซ้ำได้อีก
});
$('#run-start').addEventListener('click', start);
$('#run-clear').addEventListener('click', () => { selected = []; message(''); renderPreviews(); });

const drop = $('#run-drop');
for (const name of ['dragenter', 'dragover']) {
  drop.addEventListener(name, (event) => { event.preventDefault(); if (!busy) drop.classList.add('over'); });
}
for (const name of ['dragleave', 'drop']) {
  drop.addEventListener(name, (event) => { event.preventDefault(); drop.classList.remove('over'); });
}
drop.addEventListener('drop', (event) => { if (!busy) addFiles([...(event.dataTransfer?.files ?? [])]); });
