// หน้าตรวจผล OCR: ภาพต้นฉบับ ค่าที่อ่านได้ ความมั่นใจ ช่องที่ขาด คำเตือน และข้อความ OCR ดิบ
// ทุกช่องแก้ได้ ค่าที่ว่างคือ "ไม่มีข้อมูล" (NULL) ไม่มีการเติมให้เอง
import { api } from '../../api.js';
import { $, el, icons } from '../../ui.js';

// kind: date | time | km | clock | pace | int | dec1
const GROUPS = [
  ['ข้อมูลกิจกรรม', [
    ['activity_date', 'วันที่', 'date'], ['start_time', 'เวลาเริ่ม', 'time'], ['distance_m', 'ระยะทาง (กม.)', 'km'],
    ['duration_s', 'เวลารวม (ชม:นาที:วินาที)', 'clock'], ['calories_kcal', 'แคลอรี่ (kcal)', 'int'],
  ]],
  ['Pace', [['avg_pace_s_km', 'Pace เฉลี่ย (นาที:วินาที /กม.)', 'pace'], ['best_pace_s_km', 'Pace ดีที่สุด (/กม.)', 'pace']]],
  ['Heart rate', [['avg_hr', 'HR เฉลี่ย (bpm)', 'int'], ['max_hr', 'HR สูงสุด (bpm)', 'int']]],
  ['Running dynamics', [
    ['avg_cadence', 'Cadence เฉลี่ย (spm)', 'int'], ['max_cadence', 'Cadence สูงสุด (spm)', 'int'],
    ['stride_length_cm', 'ความยาวก้าว (ซม.)', 'int'], ['elevation_gain_m', 'ความสูงสะสม (ม.)', 'int'],
  ]],
  ['Performance', [
    ['vo2max', 'VO2max', 'dec1'], ['training_effect', 'Training Effect', 'dec1'],
    ['aerobic_te', 'Aerobic TE', 'dec1'], ['anaerobic_te', 'Anaerobic TE', 'dec1'],
  ]],
];

const two = (n) => String(n).padStart(2, '0');
const toClock = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`);

const FORMAT = {
  date: (v) => v, time: (v) => v.slice(0, 5), km: (v) => String(v / 1000), clock: toClock, pace: toClock,
  int: String, dec1: String,
};

/** ข้อความในช่อง → ค่าหน่วยกลาง; '' = null; ผิดรูปแบบ = undefined */
function parse(kind, text) {
  const value = text.trim();
  if (!value) return null;
  switch (kind) {
    case 'date': return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
    case 'time': return /^\d{2}:\d{2}$/.test(value) ? `${value}:00` : undefined;
    case 'km': return /^\d{1,3}([.,]\d{1,3})?$/.test(value) ? Math.round(Number(value.replace(',', '.')) * 1000) : undefined;
    case 'clock': case 'pace': {
      const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(value);
      if (!m || Number(m[3]) > 59 || (m[1] !== undefined && Number(m[2]) > 59)) return undefined;
      return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    }
    case 'int': return /^\d{1,5}$/.test(value) ? Number(value) : undefined;
    case 'dec1': return /^\d{1,2}([.,]\d)?$/.test(value) ? Number(value.replace(',', '.')) : undefined;
    default: return undefined;
  }
}

let current = null;
let callbacks = {};
let edited = new Set();

const confidenceBadge = (field, threshold) => {
  if (field.confidence === null || field.confidence === undefined) return null;
  const low = field.confidence < threshold;
  return el('span', { class: `badge${low ? ' danger' : ''}`, title: 'ความมั่นใจของ OCR สำหรับค่านี้' },
    `${low ? 'มั่นใจต่ำ ' : 'มั่นใจ '}${Math.round(field.confidence)}%`);
};

function fieldRow([key, label, kind]) {
  const field = current.extracted.fields[key];
  const warnings = current.extracted.warnings.filter((w) => w.field === key);
  const input = el('input', {
    id: `run-f-${key}`, name: key, 'data-kind': kind,
    type: kind === 'date' ? 'date' : kind === 'time' ? 'time' : 'text',
    inputmode: ['km', 'dec1'].includes(kind) ? 'decimal' : ['int'].includes(kind) ? 'numeric' : undefined,
    autocomplete: 'off',
    value: field ? FORMAT[kind](field.value) : '',
  });
  const status = el('span', { class: 'run-status' });
  const note = el('small', { class: 'run-warn' }, warnings.map((w) => w.message).join(' · '));
  const refresh = () => {
    const isEdited = edited.has(key);
    const empty = input.value.trim() === '';
    status.replaceChildren(
      ...(isEdited ? [el('span', { class: 'badge' }, 'แก้ไขโดยคุณ')]
        : field ? [confidenceBadge(field, current.extracted.low_confidence_below)]
          : [el('span', { class: 'badge' }, empty ? 'ไม่พบในภาพ' : 'กรอกเอง')]),
    );
    note.hidden = isEdited || !warnings.length; // คำเตือนเดิมเป็นของค่าที่อ่านมา ไม่ใช่ค่าที่แก้แล้ว
    input.setAttribute('aria-invalid', String(parse(kind, input.value) === undefined));
  };
  input.addEventListener('input', () => { edited.add(key); refresh(); });
  refresh();
  const clear = el('button', {
    type: 'button', class: 'icon', title: 'ล้างค่าช่องนี้', 'aria-label': `ล้างค่า ${label}`,
    onclick: () => { input.value = ''; edited.add(key); refresh(); input.focus(); },
  }, el('i', { 'data-lucide': 'eraser' }));
  const labelNode = el('label', { for: `run-f-${key}`, class: 'run-field' },
    el('span', {}, label, ' ', status), el('div', { class: 'run-input' }, input, clear), note);
  return labelNode;
}

function lapRow(lap, index) {
  const cell = (kind, value, label) => {
    const input = el('input', { 'data-kind': kind, type: 'text', 'aria-label': `${label} lap ${lap.lap_number}`, value: value === null ? '' : FORMAT[kind](value), autocomplete: 'off' });
    return el('td', {}, input);
  };
  return el('tr', { 'data-lap': index },
    el('td', {}, String(lap.lap_number)),
    cell('km', lap.distance_m, 'ระยะ'), cell('clock', lap.duration_s, 'เวลา'), cell('pace', lap.pace_s_km, 'pace'), cell('int', lap.avg_hr, 'HR'),
    el('td', {}, el('button', {
      type: 'button', class: 'icon', title: 'ลบ lap นี้', 'aria-label': `ลบ lap ${lap.lap_number}`,
      onclick: (event) => { event.currentTarget.closest('tr').remove(); syncLapsVisibility(); },
    }, el('i', { 'data-lucide': 'x' }))));
}

function syncLapsVisibility() {
  const rows = $('#run-laps').children.length;
  $('#run-laps-wrap').hidden = rows === 0;
  $('#run-laps-empty').hidden = rows !== 0;
}

/** ค่าปัจจุบันในฟอร์มเป็นหน่วยกลาง (Milestone 3 ใช้ส่งยืนยัน); คืน { values, laps, errors } */
export function collectDraft() {
  const values = {};
  const errors = {};
  for (const input of $('#run-review-fields').querySelectorAll('input[name]')) {
    const parsed = parse(input.dataset.kind, input.value);
    if (parsed === undefined) errors[input.name] = 'รูปแบบไม่ถูกต้อง'; else values[input.name] = parsed;
  }
  const laps = [...$('#run-laps').children].map((row) => {
    const [number, ...inputs] = row.children;
    const [distance, duration, pace, hr] = [...inputs].slice(0, 4).map((td) => td.querySelector('input'));
    return {
      lap_number: Number(number.textContent),
      distance_m: parse('km', distance.value), duration_s: parse('clock', duration.value),
      pace_s_km: parse('pace', pace.value), avg_hr: parse('int', hr.value),
    };
  });
  return { values, laps, errors };
}

function render() {
  const { extracted, images, error_message: error } = current;
  const threshold = extracted.low_confidence_below;
  const general = extracted.warnings.filter((w) => !w.field || w.field === 'laps');
  $('#run-review-warnings').replaceChildren(
    ...(extracted.missing.length ? [el('li', {}, `ไม่พบ ${extracted.missing.length} ช่องในภาพ (เว้นว่างไว้ ไม่มีการเดาค่า)`)] : []),
    ...general.map((w) => el('li', {}, w.message)),
    ...(error ? [el('li', {}, error)] : []),
  );
  $('#run-review-warnings').hidden = !$('#run-review-warnings').children.length;
  $('#run-review-images').replaceChildren(...images.map((image, i) => el('figure', {},
    el('img', { src: `/api/running/images/${image.id}`, alt: `ภาพหน้าจอ ${i + 1}`, loading: 'lazy' }),
    el('figcaption', { class: 'muted note' }, `ภาพ ${i + 1}`, image.ocr_confidence === null ? '' : ` · OCR มั่นใจ ${Math.round(image.ocr_confidence)}%`))));

  $('#run-review-fields').replaceChildren(...GROUPS.map(([title, rows]) => el('fieldset', { class: 'run-group' },
    el('legend', {}, title), el('div', { class: 'run-group-grid' }, rows.map(fieldRow)))));
  $('#run-laps').replaceChildren(...extracted.laps.map(lapRow));
  syncLapsVisibility();
  $('#run-ocr-text').replaceChildren(...images.map((image, i) => el('div', {},
    el('strong', {}, `ภาพ ${i + 1}`), el('pre', { class: 'run-pre' }, image.ocr_text || '(ไม่มีข้อความ)'))));
  void threshold;
  icons();
}

export function showReview(data, handlers = {}) {
  current = data;
  callbacks = handlers;
  edited = new Set();
  $('#run-review-message').textContent = '';
  $('#run-review-step').hidden = false;
  if (data.extracted) render();
  window.scrollTo({ top: 0 });
}

export function hideReview() {
  current = null;
  $('#run-review-step').hidden = true;
}

async function rerun() {
  const button = $('#run-rerun');
  button.disabled = true;
  $('#run-review-message').textContent = '';
  try {
    // ถามก่อนทิ้งค่าที่แก้ไว้: อ่านใหม่จะแทนที่ผลที่ยังไม่ได้ยืนยัน
    if (edited.size && !window.confirm('อ่านภาพอีกครั้งจะแทนที่ค่าที่คุณแก้ไว้ ต้องการต่อหรือไม่?')) return;
    const { import: data } = await api('POST', '/running/ocr', { import_id: current.id });
    showReview(data, callbacks);
  } catch (error) {
    $('#run-review-message').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function cancel() {
  if (!window.confirm('ยกเลิกการนำเข้านี้? ภาพและผลที่อ่านได้จะถูกลบ')) return;
  const button = $('#run-cancel');
  button.disabled = true;
  try {
    await api('DELETE', `/running/imports/${current.id}`);
    callbacks.onDone?.();
  } catch (error) {
    $('#run-review-message').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

$('#run-rerun').addEventListener('click', rerun);
$('#run-cancel').addEventListener('click', cancel);
$('#run-review-form').addEventListener('submit', (event) => event.preventDefault());
