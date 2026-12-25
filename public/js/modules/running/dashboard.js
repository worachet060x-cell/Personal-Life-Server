import { api } from '../../api.js';
import { $, el, num, today, shiftDate, shortDate, latestOnly, pageError, handleForm, clearMessages } from '../../ui.js';
import { barChart } from '../../charts.js';

const form = $('#running-range-form');
let range = '90'; // '30' | '90' | '365' | 'custom'
let custom = null;

const dateFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', day: 'numeric', month: 'short', year: '2-digit' });
const monthFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', month: 'short', year: '2-digit' });
const asDate = (date) => new Date(`${date}T00:00:00Z`);

const km = (meters) => (meters / 1000).toLocaleString('th-TH', { maximumFractionDigits: 2 });
const two = (value) => String(value).padStart(2, '0');
const clock = (seconds) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};
const pace = (seconds) => (seconds === null ? null : clock(seconds));

const tile = (label, value, unit) => el('div', {}, el('dt', {}, label),
  el('dd', {}, value ?? '–', value === null || !unit ? null : el('small', {}, ` ${unit}`)));

const line = (activity) => [
  activity.distance_m === null ? null : `${km(activity.distance_m)} กม.`,
  activity.duration_s === null ? null : clock(activity.duration_s),
  activity.avg_pace_s_km === null ? null : `${pace(activity.avg_pace_s_km)} /กม.`,
  activity.avg_hr === null ? null : `HR ${activity.avg_hr}`,
].filter(Boolean).join(' · ') || 'ไม่มีรายละเอียด';

const when = (activity) => `${dateFormat.format(asDate(activity.activity_date))}`
  + `${activity.start_time ? ` ${activity.start_time.slice(0, 5)}` : ''}`;

function renderLatest(activity) {
  const rows = [
    ['ระยะ', activity.distance_m === null ? null : km(activity.distance_m), 'กม.'],
    ['เวลา', activity.duration_s === null ? null : clock(activity.duration_s), ''],
    ['Pace เฉลี่ย', pace(activity.avg_pace_s_km), '/กม.'],
    ['HR เฉลี่ย', activity.avg_hr, 'bpm'],
    ['HR สูงสุด', activity.max_hr, 'bpm'],
    ['Cadence', activity.avg_cadence, 'spm'],
    ['แคลอรี่', activity.calories_kcal === null ? null : num(activity.calories_kcal), 'kcal'],
    ['VO2max', activity.vo2max, ''],
  ];
  $('#running-latest-date').textContent = when(activity);
  $('#running-latest').replaceChildren(...rows.map((row) => tile(...row)));
}

function render(data) {
  if (!data) return;
  const { totals, all_time: allTime, this_week: week, this_month: month } = data;
  $('#running-body').hidden = false;
  $('#running-range-label').textContent = `${dateFormat.format(asDate(data.from))} – ${dateFormat.format(asDate(data.to))}`;
  $('#running-headline').replaceChildren(
    tile('ระยะสะสมทั้งหมด', km(allTime.distance_m), 'กม.'),
    tile('กิจกรรมทั้งหมด', num(allTime.activities), 'ครั้ง'),
    tile('สัปดาห์นี้', km(week.distance_m), 'กม.'),
    tile('เดือนนี้', km(month.distance_m), 'กม.'),
  );

  const empty = totals.activities === 0;
  $('#running-empty').hidden = !empty;
  $('#running-empty-text').textContent = allTime.activities
    ? 'ไม่มีการวิ่งในช่วงนี้ ลองเลือกช่วงเวลาอื่น'
    : 'ยังไม่มีข้อมูลการวิ่ง การอัปโหลดภาพหน้าจอจะมาในขั้นถัดไป';
  $('#running-stats').hidden = empty;
  if (empty) return;

  $('#running-totals').replaceChildren(
    tile('ระยะในช่วง', km(totals.distance_m), 'กม.'),
    tile('กิจกรรมในช่วง', num(totals.activities), 'ครั้ง'),
    tile('Pace เฉลี่ย', pace(totals.avg_pace_s_km), '/กม.'),
    tile('HR เฉลี่ย', totals.avg_hr, 'bpm'),
  );
  barChart($('#running-weekly'), {
    labels: data.weeks.map((week_) => shortDate(week_.start)),
    values: data.weeks.map((week_) => week_.distance_m / 1000),
    unit: 'กม.',
  });
  barChart($('#running-monthly'), {
    labels: data.months.map((item) => monthFormat.format(asDate(item.start))),
    values: data.months.map((item) => item.distance_m / 1000),
    unit: 'กม.',
  });
  renderLatest(data.latest);
  $('#running-recent').replaceChildren(...data.recent.map((activity) => el('li', {},
    el('div', { class: 'grow' },
      el('strong', { class: 'block' }, when(activity)),
      el('span', { class: 'muted' }, line(activity))))));
}

const load = latestOnly(async () => {
  pageError();
  const to = range === 'custom' ? custom.to : today();
  const from = range === 'custom' ? custom.from : shiftDate(to, -(Number(range) - 1));
  try {
    return await api('GET', `/running/dashboard?from=${from}&to=${to}`);
  } catch (error) {
    pageError(error);
    $('#running-body').hidden = true;
    return null;
  }
}, render);

function showRangeButtons() {
  for (const button of document.querySelectorAll('[data-run-range]')) {
    button.setAttribute('aria-pressed', String(button.dataset.runRange === range));
  }
  form.hidden = range !== 'custom';
}

export function showRunningDashboard() {
  showRangeButtons();
  form.elements.from.max = today();
  form.elements.to.max = today();
  if (range !== 'custom' || custom) load();
}

for (const button of document.querySelectorAll('[data-run-range]')) {
  button.addEventListener('click', () => {
    range = button.dataset.runRange;
    clearMessages(form);
    if (range === 'custom') {
      form.elements.from.value ||= shiftDate(today(), -89);
      form.elements.to.value ||= today();
      custom = { from: form.elements.from.value, to: form.elements.to.value };
    }
    showRangeButtons();
    load();
  });
}

handleForm(form, async ({ from, to }) => {
  if (!from || !to || from > to) throw new Error('เลือกวันเริ่มและวันสิ้นสุดให้ถูกต้อง');
  custom = { from, to };
  await load();
});
