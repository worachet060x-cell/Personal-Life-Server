import { api } from '../../api.js';
import { $, el, num, today, shiftDate, shortDate, latestOnly, pageError, handleForm, clearMessages } from '../../ui.js';
import { barChart, lineChart } from '../../charts.js';

const form = $('#range-form');
let range = '30'; // '7' | '30' | '90' | 'custom'
let custom = null;
let period = 'weeks';
let data = null;
let openDay = () => {};
let workout = null;
let metric = 'sessions';
let progressMetric = 'estimated_1rm_kg';
let progressExercise = null;
const MUSCLES = { chest: 'อก', back: 'หลัง', shoulders: 'ไหล่', arms: 'แขน', legs: 'ขา', core: 'หน้าท้อง', full_body: 'ทั้งตัว' };
const PROGRESS = {
  estimated_1rm_kg: ['1RM โดยประมาณ', 'kg'],
  max_weight_kg: ['น้ำหนักสูงสุด', 'kg'],
  volume_kg: ['วอลุ่ม', 'kg'],
};

const DAY_MS = 86400000;
const dayNumber = (date) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const fromDayNumber = (value) => shortDate(new Date(value * DAY_MS).toISOString().slice(0, 10));
const dateFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', day: 'numeric', month: 'short', year: '2-digit' });
const monthFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', month: 'short', year: '2-digit' });
const asDate = (date) => new Date(`${date}T00:00:00Z`);
const orDash = (value) => (value === null ? '–' : num(value));

const table = (headers, rows) => [
  el('thead', {}, el('tr', {}, headers.map((text) => el('th', { scope: 'col' }, text)))),
  el('tbody', {}, rows.map((cells) => el('tr', {}, cells.map((cell) => el('td', {}, cell))))),
];

const tile = (label, value, unit) => el('div', {}, el('dt', {}, label),
  el('dd', {}, orDash(value), value === null ? null : el('small', {}, ` ${unit}`)));

function renderPeriod() {
  const groups = data[period];
  const label = (group) => (period === 'months'
    ? monthFormat.format(asDate(group.start))
    : `${shortDate(group.from)} – ${shortDate(group.to)}`);

  for (const button of document.querySelectorAll('[data-wmetric]')) {
  button.addEventListener('click', () => { metric = button.dataset.wmetric; if (workout) renderWeekly(); });
}
for (const button of document.querySelectorAll('[data-pmetric]')) {
  button.addEventListener('click', () => { progressMetric = button.dataset.pmetric; loadProgress(); });
}
$('#progress-exercise').addEventListener('change', (event) => { progressExercise = Number(event.target.value); loadProgress(); });

for (const button of document.querySelectorAll('[data-period]')) {
    button.setAttribute('aria-pressed', String(button.dataset.period === period));
  }
  barChart($('#period-chart'), {
    labels: groups.map((group) => (period === 'months' ? label(group) : shortDate(group.from))),
    values: groups.map((group) => group.averages.calories_kcal),
    unit: 'kcal เฉลี่ย/วัน',
  });
  $('#period-table').replaceChildren(...table(
    ['ช่วง', 'วันที่บันทึก', 'รวม kcal', 'เฉลี่ย/วัน', 'โปรตีน', 'คาร์บ', 'ไขมัน'],
    [...groups].reverse().map((group) => [
      label(group), num(group.days_logged), group.days_logged ? num(group.total_calories_kcal) : '–',
      orDash(group.averages.calories_kcal), orDash(group.averages.protein_g),
      orDash(group.averages.carbs_g), orDash(group.averages.fat_g),
    ]),
  ));
}

function render(result) {
  if (!result) return;
  data = result;
  $('#analytics-body').hidden = false;
  const { averages, days, weights } = data;
  const labels = days.map((day) => shortDate(day.date));

  $('#range-label').textContent = `${dateFormat.format(asDate(data.from))} – ${dateFormat.format(asDate(data.to))} · `
    + `ค่าเฉลี่ยจาก ${data.days_logged} วันที่บันทึกอาหาร จากทั้งหมด ${days.length} วัน`
    + `${data.to === today() ? ' (วันนี้อาจยังบันทึกไม่ครบ)' : ''}`;
  $('#averages').replaceChildren(
    tile('พลังงานเฉลี่ย/วัน', averages.calories_kcal, 'kcal'),
    tile('โปรตีนเฉลี่ย', averages.protein_g, 'g'),
    tile('คาร์บเฉลี่ย', averages.carbs_g, 'g'),
    tile('ไขมันเฉลี่ย', averages.fat_g, 'g'),
  );

  barChart($('#calorie-chart'), {
    labels, values: days.map((d) => d.calories_kcal), target: days.map((d) => d.calorie_goal_kcal), unit: 'kcal',
  });
  renderPeriod();

  $('#analytics-weight').parentElement.hidden = !weights.length;
  const change = weights.length > 1 ? weights.at(-1).weight_kg - weights[0].weight_kg : null;
  $('#weight-change').textContent = !weights.length
    ? 'ไม่มีข้อมูลน้ำหนักในช่วงนี้'
    : change === null
      ? `บันทึกครั้งเดียว: ${num(weights[0].weight_kg)} kg`
      : `${num(weights[0].weight_kg)} → ${num(weights.at(-1).weight_kg)} kg (${change > 0 ? '+' : ''}${num(change)} kg)`;
  if (weights.length) {
    lineChart($('#analytics-weight'), {
      points: weights.map((w) => ({ x: dayNumber(w.date), y: w.weight_kg })),
      target: data.target_weight_kg,
      unit: 'kg',
      formatDay: fromDayNumber,
    });
  }

  $('#water-average').textContent = data.water_days
    ? `เฉลี่ย ${num(data.average_water_ml)} ml จาก ${data.water_days} วันที่บันทึก`
    : 'ไม่มีข้อมูลน้ำดื่มในช่วงนี้';
  barChart($('#analytics-water'), {
    labels, values: days.map((d) => d.water_ml), target: days.map((d) => d.water_goal_ml), unit: 'ml',
  });

  const recorded = days.filter((d) => d.calories_kcal !== null || d.water_ml !== null).reverse();
  $('#history-table').replaceChildren(...(recorded.length
    ? table(['วันที่', 'kcal', 'โปรตีน', 'คาร์บ', 'ไขมัน', 'น้ำ (ml)'], recorded.map((day) => [
      el('button', { type: 'button', onclick: () => openDay(day.date) }, dateFormat.format(asDate(day.date))),
      orDash(day.calories_kcal), orDash(day.protein_g), orDash(day.carbs_g), orDash(day.fat_g), orDash(day.water_ml),
    ]))
    : [el('caption', { class: 'muted' }, 'ไม่มีรายการในช่วงนี้')]));
}

function renderWeekly() {
  for (const button of document.querySelectorAll('[data-wmetric]')) {
    button.setAttribute('aria-pressed', String(button.dataset.wmetric === metric));
  }
  barChart($('#workout-weekly'), {
    labels: workout.weeks.map((week) => shortDate(week.from)),
    values: workout.weeks.map((week) => week[metric]),
    unit: metric === 'sessions' ? 'ครั้ง' : 'kg',
  });
}

const loadProgress = latestOnly(async () => {
  if (!progressExercise) return null;
  try {
    return await api('GET', `/analytics/workouts/exercises/${progressExercise}?from=${workout.from}&to=${workout.to}`);
  } catch (error) {
    pageError(error);
    return null;
  }
}, (result) => {
  for (const button of document.querySelectorAll('[data-pmetric]')) {
    button.setAttribute('aria-pressed', String(button.dataset.pmetric === progressMetric));
  }
  const [label, unit] = PROGRESS[progressMetric];
  const points = (result?.points ?? []).filter((point) => point[progressMetric] !== null && point[progressMetric] > 0);
  $('#workout-progress').parentElement.hidden = points.length === 0;
  if (!result) { $('#progress-note').textContent = ''; return; }
  if (!points.length) {
    $('#progress-note').textContent = `ท่านี้ยังไม่มีข้อมูล${label}ในช่วงนี้ (ท่าน้ำหนักตัวจะไม่มีน้ำหนักและวอลุ่ม)`;
    return;
  }
  const first = points[0][progressMetric];
  const last = points.at(-1)[progressMetric];
  $('#progress-note').textContent = points.length > 1
    ? `${label}: ${num(first)} → ${num(last)} ${unit} (${last - first > 0 ? '+' : ''}${num(Math.round((last - first) * 100) / 100)} ${unit}) จาก ${points.length} ครั้งที่ซ้อม`
    : `${label}: ${num(last)} ${unit} (ซ้อมครั้งเดียวในช่วงนี้)`;
  lineChart($('#workout-progress'), {
    points: points.map((point) => ({ x: dayNumber(point.date), y: point[progressMetric] })),
    unit,
    formatDay: fromDayNumber,
  });
});

function renderWorkout(result) {
  if (!result) return;
  workout = result;
  const empty = result.sessions === 0;
  $('#workout-empty').hidden = !empty;
  $('#workout-stats').hidden = empty;
  if (empty) return;

  $('#workout-tiles').replaceChildren(
    tile('ครั้งที่ซ้อม', result.sessions, 'ครั้ง'),
    tile('ซ้อมสัปดาห์ละ', result.sessions_per_week, 'ครั้ง'),
    tile('เซ็ตรวม', result.sets, 'เซ็ต'),
    tile('วอลุ่มรวม', result.volume_kg, 'kg'),
  );
  renderWeekly();
  barChart($('#workout-muscles'), {
    labels: result.muscle_groups.map((item) => MUSCLES[item.muscle_group] ?? item.muscle_group),
    values: result.muscle_groups.map((item) => item.sets),
    unit: 'เซ็ต',
  });

  const select = $('#progress-exercise');
  select.replaceChildren(...result.exercises.map((item) => el('option', { value: item.exercise_id }, item.name)));
  if (!result.exercises.some((item) => item.exercise_id === Number(progressExercise))) progressExercise = result.exercises[0].exercise_id;
  select.value = progressExercise;
  loadProgress();

  $('#workout-exercises').replaceChildren(...table(
    ['ท่า', 'กลุ่ม', 'ครั้งที่ซ้อม', 'เซ็ต', 'หนักสุด (kg)', 'วอลุ่ม (kg)'],
    result.exercises.map((item) => [
      item.name, MUSCLES[item.muscle_group], num(item.sessions), num(item.sets), orDash(item.max_weight_kg), num(item.volume_kg),
    ]),
  ));
}

const loadWorkout = latestOnly(async () => {
  const { from, to } = range === 'custom' ? custom : { from: shiftDate(today(), 1 - Number(range)), to: today() };
  try {
    return await api('GET', `/analytics/workouts?from=${from}&to=${to}`);
  } catch (error) {
    $('#workout-stats').hidden = true;
    pageError(error);
    return null;
  }
}, renderWorkout);

const load = latestOnly(async () => {
  pageError();
  const { from, to } = range === 'custom' ? custom : { from: shiftDate(today(), 1 - Number(range)), to: today() };
  try {
    loadWorkout();
    return await api('GET', `/analytics/summary?from=${from}&to=${to}`);
  } catch (error) {
    $('#analytics-body').hidden = true; // ไม่ให้ตัวเลขของช่วงเก่าค้างอยู่
    pageError(error);
    return null;
  }
}, render);

function select(next) {
  range = next;
  for (const button of document.querySelectorAll('[data-range]')) {
    button.setAttribute('aria-pressed', String(button.dataset.range === range));
  }
  form.hidden = range !== 'custom';
}

export function showAnalytics(onOpenDay) {
  openDay = onOpenDay;
  select(range);
  form.elements.from.max = today();
  form.elements.to.max = today();
  form.elements.from.value ||= shiftDate(today(), -29);
  form.elements.to.value ||= today();
  return load();
}

for (const button of document.querySelectorAll('[data-range]')) {
  button.addEventListener('click', () => {
    clearMessages(form);
    select(button.dataset.range);
    if (range !== 'custom') load();
    else form.requestSubmit();
  });
}

for (const button of document.querySelectorAll('[data-period]')) {
  button.addEventListener('click', () => {
    period = button.dataset.period;
    renderPeriod();
  });
}

handleForm(form, async ({ from, to }) => {
  if (!from || !to || from > to) throw new Error('เลือกวันเริ่มและวันสิ้นสุดให้ถูกต้อง');
  custom = { from, to };
  await load();
});
