// แปลงข้อความ OCR (หน้าจอ Huawei Health) เป็นค่ากลางของระบบ
// หลักการ: อ่านไม่ออก/ไม่แน่ใจ = null ห้ามเดา และห้ามแก้ค่าให้ตรงกันเอง ทำได้แค่ "เตือน"
// หน่วยกลาง: ระยะ/ความชัน = เมตร, เวลา = วินาที, pace = วินาที/กม., HR = bpm, cadence = ก้าว/นาที
const { paceSecondsPerKm } = require('./pace');

const LOW_CONFIDENCE = 70; // ต่ำกว่านี้ให้ผู้ใช้ตรวจเป็นพิเศษ
const GAP = '[^\\d\\n]{0,24}'; // ตัวอักษรคั่นระหว่างชื่อช่องกับตัวเลข

const PACE = String.raw`(\d{1,2})\s*['′’:]\s*(\d{2})(?:\s*(?:["″”]|''|’’))?`;
const CLOCK = String.raw`(\d{1,2}):(\d{2})(?::(\d{2}))?`;
const DECIMAL = String.raw`(\d{1,3}(?:[.,]\d{1,2})?)`;
const INTEGER = String.raw`(\d{1,4})`;

const num = (text) => Number(String(text).replace(',', '.'));
const clockSeconds = ([h, m, s]) => (s === undefined ? Number(h) * 60 + Number(m) : Number(h) * 3600 + Number(m) * 60 + Number(s));

// ---------- ช่องแบบมีชื่อกำกับ ----------
// read: แปลงผลจับ regex เป็นค่าหน่วยกลาง (หรือ null ถ้าเป็นไปไม่ได้)
const FIELDS = [
  {
    key: 'distance_m',
    label: /(?<!lap\s)(?<!split\s)(distance|ระยะทาง)/i,
    value: new RegExp(`${DECIMAL}\\s*(?:km|kilomet\\w*|กม)?`, 'i'),
    read: (m) => Math.round(num(m[1]) * 1000),
  },
  {
    key: 'duration_s',
    label: /(?<!start\s)(?<!lap\s)(workout\s*duration|duration|moving\s*time|total\s*time|ระยะเวลา|เวลา)/i,
    value: new RegExp(CLOCK),
    read: (m) => clockSeconds([m[1], m[2], m[3]]),
  },
  {
    key: 'avg_pace_s_km',
    label: /(avg\.?|average)\s*pace|pace\s*\(?\s*avg|pace\s*เฉลี่ย|ความเร็วเฉลี่ย/i,
    value: new RegExp(PACE),
    read: (m) => Number(m[1]) * 60 + Number(m[2]),
  },
  {
    key: 'best_pace_s_km',
    label: /(best|fastest|max\.?)\s*pace/i,
    value: new RegExp(PACE),
    read: (m) => Number(m[1]) * 60 + Number(m[2]),
  },
  {
    key: 'avg_hr',
    label: /(avg\.?|average)\s*(heart\s*rate|hr)|หัวใจเฉลี่ย/i,
    value: new RegExp(INTEGER),
    read: (m) => Number(m[1]),
  },
  {
    key: 'max_hr',
    label: /(max\.?|maximum)\s*(heart\s*rate|hr)|หัวใจสูงสุด/i,
    value: new RegExp(INTEGER),
    read: (m) => Number(m[1]),
  },
  {
    key: 'avg_cadence',
    label: /(avg\.?|average)\s*cadence|ก้าวเฉลี่ย/i,
    value: new RegExp(INTEGER),
    read: (m) => Number(m[1]),
  },
  {
    key: 'max_cadence',
    label: /(max\.?|maximum)\s*cadence|ก้าวสูงสุด/i,
    value: new RegExp(INTEGER),
    read: (m) => Number(m[1]),
  },
  {
    key: 'stride_length_cm',
    label: /(avg\.?|average)?\s*stride(\s*length)?|ความยาวก้าว/i,
    // "1.05 m" = เมตร, "105 cm" หรือเลขเปล่า = เซนติเมตร
    value: new RegExp(`${DECIMAL}\\s*(m|cm)?\\b`, 'i'),
    read: (m) => {
      const value = num(m[1]);
      return m[2]?.toLowerCase() === 'm' || (value < 3 && !m[2]) ? Math.round(value * 100) : Math.round(value);
    },
  },
  {
    key: 'elevation_gain_m',
    label: /elevation\s*gain|total\s*ascent|cumulative\s*(climb|ascent)|ascent|ความสูงสะสม/i,
    value: new RegExp(INTEGER),
    read: (m) => Number(m[1]),
  },
  {
    key: 'calories_kcal',
    label: /calories|แคลอรี่/i,
    value: new RegExp(INTEGER),
    read: (m) => Number(m[1]),
  },
  {
    key: 'vo2max',
    label: /vo2\s*max/i,
    value: new RegExp(String.raw`(\d{2}(?:[.,]\d)?)`),
    read: (m) => num(m[1]),
  },
  {
    key: 'training_effect',
    label: /(?<!aerobic\s)(?<!anaerobic\s)training\s*effect/i,
    value: new RegExp(String.raw`(\d(?:[.,]\d)?)`),
    read: (m) => num(m[1]),
  },
  {
    key: 'aerobic_te',
    label: /(?<!an)aerobic\s*(training\s*)?(effect|te)/i,
    value: new RegExp(String.raw`(\d(?:[.,]\d)?)`),
    read: (m) => num(m[1]),
  },
  {
    key: 'anaerobic_te',
    label: /anaerobic\s*(training\s*)?(effect|te)/i,
    value: new RegExp(String.raw`(\d(?:[.,]\d)?)`),
    read: (m) => num(m[1]),
  },
];

// ช่วงที่เป็นไปได้ของแต่ละช่อง นอกช่วง = เตือน (ไม่แก้ค่า)
const LIMITS = {
  distance_m: [100, 100000, 'ระยะ 0.1–100 กม.'],
  duration_s: [30, 86400, 'เวลา 30 วินาที–24 ชม.'],
  avg_pace_s_km: [120, 1200, 'pace 2:00–20:00 /กม.'],
  best_pace_s_km: [100, 1200, 'pace 1:40–20:00 /กม.'],
  avg_hr: [30, 250, 'HR 30–250 bpm'],
  max_hr: [30, 250, 'HR 30–250 bpm'],
  avg_cadence: [60, 260, 'cadence 60–260 spm'],
  max_cadence: [60, 300, 'cadence 60–300 spm'],
  stride_length_cm: [30, 250, 'ความยาวก้าว 30–250 ซม.'],
  elevation_gain_m: [0, 5000, 'ความชัน 0–5000 ม.'],
  calories_kcal: [1, 20000, 'แคลอรี่ 1–20000 kcal'],
  vo2max: [10, 90, 'VO2max 10–90'],
  training_effect: [0, 5, 'Training Effect 0–5'],
  aerobic_te: [0, 5, 'Aerobic TE 0–5'],
  anaerobic_te: [0, 5, 'Anaerobic TE 0–5'],
};

const CORE_FIELDS = ['activity_date', 'distance_m', 'duration_s'];
const ALL_FIELDS = ['activity_date', 'start_time', ...FIELDS.map((f) => f.key)];

// ---------- วันที่และเวลาเริ่ม ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const two = (n) => String(n).padStart(2, '0');

function validDate(year, month, day) {
  const y = year > 2400 ? year - 543 : year; // พ.ศ. → ค.ศ.
  const date = new Date(Date.UTC(y, month - 1, day));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${y}-${two(month)}-${two(day)}`;
}

/** คืน { date, ambiguous, index, length } หรือ null */
function findDate(line) {
  let m = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(line);
  if (m) {
    const date = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
    if (date) return { date, ambiguous: false, index: m.index, length: m[0].length };
  }
  m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/.exec(line);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    const date = validDate(Number(m[3]), b, a); // วัน/เดือน/ปี
    if (date) return { date, ambiguous: a <= 12 && b <= 12 && a !== b, index: m.index, length: m[0].length };
  }
  m = /\b(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})\b/.exec(line);
  if (m && MONTHS.includes(m[2].slice(0, 3).toLowerCase())) {
    const date = validDate(Number(m[3]), MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, Number(m[1]));
    if (date) return { date, ambiguous: false, index: m.index, length: m[0].length };
  }
  m = /\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b/.exec(line);
  if (m && MONTHS.includes(m[1].slice(0, 3).toLowerCase())) {
    const date = validDate(Number(m[3]), MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, Number(m[2]));
    if (date) return { date, ambiguous: false, index: m.index, length: m[0].length };
  }
  return null;
}

function findStartTime(line, after = 0) {
  const m = /(?<![\d:])(\d{1,2}):(\d{2})(?!:\d)\s*(am|pm)?/i.exec(line.slice(after));
  if (!m) return null;
  let hour = Number(m[1]);
  const minute = Number(m[2]);
  if (m[3]) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
  }
  if (hour > 23 || minute > 59) return null;
  return `${two(hour)}:${two(minute)}:00`;
}

// ---------- ค้นหาค่าใกล้ชื่อช่อง ----------
// Huawei วางตัวเลขได้ทั้งหลังชื่อ (บรรทัดเดียวกัน/บรรทัดถัดไป) และเหนือชื่อ จึงลองตามลำดับนี้
function locate(lines, field) {
  for (let i = 0; i < lines.length; i += 1) {
    const label = field.label.exec(lines[i].text);
    if (!label) continue;
    const same = lines[i].text.slice(label.index + label[0].length);
    const attempts = [
      [new RegExp(`^${GAP}${field.value.source}`, field.value.flags), same, i],
      [new RegExp(`^\\s*${field.value.source}`, field.value.flags), lines[i + 1]?.text ?? '', i + 1],
      [new RegExp(`^\\s*${field.value.source}`, field.value.flags), lines[i - 1]?.text ?? '', i - 1],
    ];
    for (const [pattern, text, lineIndex] of attempts) {
      const match = pattern.exec(text);
      if (!match) continue;
      // ตัวเลขที่ถูกตัดกลางคัน (เช่น "5" จาก "5.02") ไม่ใช่ค่าของช่องนี้
      if (/^([\d.,:'′’]|[/-]\d)/.test(text.slice(match[0].length + (match.index ?? 0)))) continue;
      const value = field.read(match);
      if (Number.isFinite(value)) return { value, raw: match[0].trim(), line: lineIndex };
    }
  }
  return null;
}

// ---------- lap ----------
const LAP_ROW = new RegExp(
  String.raw`^\s*(\d{1,3})[\s.)]+${DECIMAL}\s*(?:km|กม)?\s+${CLOCK}\s+${PACE}(?:\s+(\d{2,3})\b)?`,
  'i',
);

function parseLaps(lines) {
  const laps = [];
  for (const { text, confidence } of lines) {
    const m = LAP_ROW.exec(text);
    if (!m) continue;
    const distance = Math.round(num(m[2]) * 1000);
    const duration = clockSeconds([m[3], m[4], m[5]]);
    const pace = Number(m[6]) * 60 + Number(m[7]);
    // กันบรรทัดที่บังเอิญหน้าตาคล้าย lap: pace ต้องสอดคล้องกับระยะ/เวลาของ lap เอง
    const computed = paceSecondsPerKm(distance, duration);
    if (!computed || Math.abs(computed - pace) / pace > 0.08) continue;
    laps.push({
      lap_number: Number(m[1]),
      distance_m: distance,
      duration_s: duration,
      pace_s_km: pace,
      avg_hr: m[8] ? Number(m[8]) : null,
      raw: text.trim(),
      confidence,
    });
  }
  // ลำดับ lap ต้องไม่ซ้ำ: ซ้ำ = OCR อ่านผิดหรืออ่านซ้ำ เก็บอันที่ confidence สูงกว่า
  const byNumber = new Map();
  for (const lap of laps) {
    const old = byNumber.get(lap.lap_number);
    if (!old || (lap.confidence ?? 0) > (old.confidence ?? 0)) byNumber.set(lap.lap_number, lap);
  }
  return [...byNumber.values()].sort((a, b) => a.lap_number - b.lap_number);
}

// ---------- อ่านจากภาพเดียว ----------
/**
 * lines: [{ text, confidence }] จาก OCR; imageConfidence: ความมั่นใจรวมของภาพ (0-100)
 * คืน { fields: { key: { value, raw, confidence } }, laps, notes }
 */
function parseScreenshot(lines, imageConfidence = null) {
  const clean = lines.map((l) => ({ text: String(l.text ?? '').replace(/\s+/g, ' ').trim(), confidence: l.confidence ?? imageConfidence }))
    .filter((l) => l.text);
  const fields = {};
  const notes = [];
  const put = (key, value, raw, lineIndex) => {
    const confidence = clean[lineIndex]?.confidence ?? imageConfidence;
    fields[key] = { value, raw, confidence: confidence === null ? null : Math.round(confidence * 10) / 10 };
  };

  for (let i = 0; i < clean.length; i += 1) {
    const found = findDate(clean[i].text);
    if (!found) continue;
    put('activity_date', found.date, clean[i].text.slice(found.index, found.index + found.length), i);
    if (found.ambiguous) notes.push({ field: 'activity_date', code: 'date_ambiguous', message: 'วันที่อาจเป็นเดือน/วันสลับกัน กรุณาตรวจ' });
    const time = findStartTime(clean[i].text, found.index + found.length);
    if (time) put('start_time', time, time.slice(0, 5), i);
    break;
  }
  if (!fields.start_time) {
    const labelled = clean.findIndex((l) => /start(ed)?\s*(time)?|เริ่ม/i.test(l.text) && findStartTime(l.text));
    if (labelled >= 0) {
      const time = findStartTime(clean[labelled].text);
      put('start_time', time, time.slice(0, 5), labelled);
    }
  }

  for (const field of FIELDS) {
    const hit = locate(clean, field);
    if (hit) put(field.key, hit.value, hit.raw, hit.line);
  }

  // ระยะที่ไม่มีคำว่า Distance กำกับ: "5.02 km" ที่ชัดเจนเท่านั้น
  if (!fields.distance_m) {
    for (let i = 0; i < clean.length; i += 1) {
      const m = /(?<![\d.:])(\d{1,3}[.,]\d{1,2})\s*(?:km|กม)\b/i.exec(clean[i].text);
      if (m) { put('distance_m', Math.round(num(m[1]) * 1000), m[0], i); break; }
    }
  }
  // แคลอรี่ที่เขียนว่า "320 kcal"
  if (!fields.calories_kcal) {
    for (let i = 0; i < clean.length; i += 1) {
      const m = /(\d{2,4})\s*kcal/i.exec(clean[i].text);
      if (m) { put('calories_kcal', Number(m[1]), m[0], i); break; }
    }
  }

  const laps = parseLaps(clean);
  if (laps.length) notes.push({ field: 'laps', code: 'laps_found', message: `พบ ${laps.length} lap` });
  return { fields, laps, notes };
}

// ---------- รวมหลายภาพของการวิ่งครั้งเดียว ----------
/** parsed: [{ imageId, confidence, fields, laps, notes }] ช่องเดียวกัน ใช้ค่าจากภาพที่ confidence สูงกว่า */
function mergeScreenshots(parsed) {
  const merged = {};
  const conflicts = [];
  for (const item of parsed) {
    for (const [key, field] of Object.entries(item.fields)) {
      const entry = { ...field, image_id: item.imageId };
      const old = merged[key];
      if (!old) { merged[key] = entry; continue; }
      if (old.value !== entry.value) conflicts.push({ key, kept: old, other: entry });
      if ((entry.confidence ?? 0) > (old.confidence ?? 0)) merged[key] = entry;
    }
  }
  const bestLaps = parsed.map((p) => p.laps).sort((a, b) => b.length - a.length)[0] ?? [];
  return { fields: merged, laps: bestLaps, conflicts };
}

// ---------- ตรวจความสมเหตุสมผล ----------
function checkPlausibility(fields, laps, today) {
  const warnings = [];
  const warn = (field, code, message) => warnings.push({ field, code, message });
  const get = (key) => fields[key]?.value ?? null;

  for (const [key, [min, max, text]] of Object.entries(LIMITS)) {
    const value = get(key);
    if (value !== null && (value < min || value > max)) warn(key, 'out_of_range', `ค่าผิดปกติ (${text}) กรุณาตรวจ`);
  }
  for (const [key, field] of Object.entries(fields)) {
    if (field.confidence !== null && field.confidence < LOW_CONFIDENCE) {
      warn(key, 'low_confidence', `OCR มั่นใจต่ำ (${field.confidence}%) กรุณาตรวจกับภาพต้นฉบับ`);
    }
  }
  const date = get('activity_date');
  if (date && date > today) warn('activity_date', 'future_date', 'วันที่เป็นอนาคต');
  if (date && date < '2000-01-01') warn('activity_date', 'out_of_range', 'วันที่เก่าผิดปกติ');

  const computed = paceSecondsPerKm(get('distance_m'), get('duration_s'));
  const avgPace = get('avg_pace_s_km');
  if (computed && avgPace && Math.abs(computed - avgPace) / avgPace > 0.05) {
    warn('avg_pace_s_km', 'pace_mismatch',
      `Pace ที่อ่านได้ไม่ตรงกับระยะ/เวลา (คำนวณได้ ${Math.floor(computed / 60)}:${two(computed % 60)} /กม.) ระบบไม่แก้ค่าให้ ตรวจว่าช่องไหนอ่านผิด`);
  }
  if (get('avg_hr') !== null && get('max_hr') !== null && get('max_hr') < get('avg_hr')) {
    warn('max_hr', 'hr_order', 'HR สูงสุดต่ำกว่า HR เฉลี่ย');
  }
  if (get('avg_cadence') !== null && get('max_cadence') !== null && get('max_cadence') < get('avg_cadence')) {
    warn('max_cadence', 'cadence_order', 'Cadence สูงสุดต่ำกว่า cadence เฉลี่ย');
  }
  if (avgPace && get('best_pace_s_km') && get('best_pace_s_km') > avgPace) {
    warn('best_pace_s_km', 'pace_order', 'Pace ที่ดีที่สุดช้ากว่า pace เฉลี่ย');
  }
  if (laps.length && get('distance_m')) {
    const lapTotal = laps.reduce((sum, lap) => sum + (lap.distance_m ?? 0), 0);
    if (lapTotal > get('distance_m') * 1.05) warn('laps', 'lap_total', 'ระยะรวมของ lap มากกว่าระยะทั้งหมด');
  }
  return warnings;
}

const missingFields = (fields) => ALL_FIELDS.filter((key) => !fields[key]);

module.exports = {
  LOW_CONFIDENCE, CORE_FIELDS, ALL_FIELDS, LIMITS,
  parseScreenshot, mergeScreenshots, checkPlausibility, missingFields, findDate,
};
