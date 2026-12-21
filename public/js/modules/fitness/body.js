import { api } from '../../api.js';
import { $, el, icons, iconButton, num, shortDate, today, pageError, act, handleForm, clearMessages, showSuccess } from '../../ui.js';
import { lineChart } from '../../charts.js';

const form = $('#body-form');
let editingId = null;

const DAY_MS = 86400000;
const dayNumber = (date) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;
const fromDayNumber = (value) => shortDate(new Date(value * DAY_MS).toISOString().slice(0, 10));
const fullDate = (date) => new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', dateStyle: 'medium' }).format(new Date(`${date}T00:00:00Z`));

function reset() {
  editingId = null;
  form.reset();
  clearMessages(form);
  form.elements.measurement_date.max = today();
  form.elements.measurement_date.value = today();
  $('#body-form-title').textContent = 'บันทึกข้อมูลใหม่';
  $('#body-cancel').hidden = true;
}

function edit(metric) {
  reset();
  editingId = metric.id;
  for (const [name, value] of Object.entries(metric)) {
    if (form.elements[name]) form.elements[name].value = value ?? '';
  }
  $('#body-form-title').textContent = `แก้ไขข้อมูลวันที่ ${fullDate(metric.measurement_date)}`;
  $('#body-cancel').hidden = false;
  form.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function row(metric) {
  const details = [
    ['เอว', metric.waist_cm, 'cm'], ['อก', metric.chest_cm, 'cm'], ['แขน', metric.arm_cm, 'cm'],
    ['ต้นขา', metric.thigh_cm, 'cm'], ['ไขมัน', metric.body_fat_pct, '%'],
  ].filter(([, value]) => value !== null).map(([label, value, unit]) => `${label} ${num(value)} ${unit}`);
  if (metric.notes) details.push(metric.notes);

  return el('li', {},
    el('span', { class: 'grow' }, fullDate(metric.measurement_date), el('small', { class: 'muted block' }, details.join(' · '))),
    el('strong', {}, `${num(metric.weight_kg)} kg`),
    iconButton('pencil', `แก้ไขข้อมูล ${metric.measurement_date}`, () => edit(metric)),
    iconButton('trash-2', `ลบข้อมูล ${metric.measurement_date}`, () => act(async () => {
      if (!window.confirm(`ลบข้อมูลวันที่ ${fullDate(metric.measurement_date)} ?`)) return;
      await api('DELETE', `/body-metrics/${metric.id}`);
      if (editingId === metric.id) reset();
      await refresh();
    })));
}

function summary(latest, target) {
  if (!latest) return 'ยังไม่มีข้อมูล บันทึกน้ำหนักครั้งแรกเพื่อเริ่มกราฟ';
  const now = `ล่าสุด ${num(latest.weight_kg)} kg`;
  if (!target) return `${now} · ตั้งน้ำหนักเป้าหมายได้ในโปรไฟล์`;
  const difference = Math.abs(latest.weight_kg - target);
  return `${now} · เป้าหมาย ${num(target)} kg · ${difference < 0.05 ? 'ถึงเป้าแล้ว' : `ห่าง ${num(difference)} kg`}`;
}

async function refresh() {
  const { metrics, target_weight_kg: target } = await api('GET', '/body-metrics');
  $('#weight-summary').textContent = summary(metrics[0], target);
  $('#body-list').replaceChildren(...(metrics.length ? metrics.map(row) : [el('li', { class: 'muted' }, 'ยังไม่มีข้อมูล')]));
  $('#weight-chart').parentElement.hidden = !metrics.length;
  if (metrics.length) {
    lineChart($('#weight-chart'), {
      points: [...metrics].reverse().map((m) => ({ x: dayNumber(m.measurement_date), y: m.weight_kg })),
      target,
      unit: 'kg',
      formatDay: fromDayNumber,
    });
  }
  icons();
}

export async function showBody() {
  pageError();
  reset();
  try {
    await refresh();
  } catch (error) {
    pageError(error);
  }
}

handleForm(form, async (data) => {
  await api(editingId ? 'PUT' : 'POST', editingId ? `/body-metrics/${editingId}` : '/body-metrics', data);
  reset();
  showSuccess(form, 'บันทึกแล้ว');
  await refresh();
});

$('#body-cancel').addEventListener('click', reset);
