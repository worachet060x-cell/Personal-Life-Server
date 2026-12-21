// รายการประจำ: ค่าเช่า ค่าเน็ต เงินเดือน ฯลฯ (ฝั่ง server ลงรายการให้เองเมื่อถึงวันครบรอบ)
import { api } from '../../api.js';
import { $, el, icons, money, shortDate, today, latestOnly, pageError, act, handleForm, clearMessages } from '../../ui.js';
import { KINDS, loadCategories, categoriesOf } from './finance-tx.js';

const FREQUENCY = { weekly: 'ทุกสัปดาห์', monthly: 'ทุกเดือน', yearly: 'ทุกปี' };
const dialog = $('#rec-dialog');
const form = $('#rec-form');
let editing = null;

const needsCategory = () => form.elements.kind.value === 'income' || form.elements.kind.value === 'expense';

function fillCategories(selected) {
  $('#rec-category-label').hidden = !needsCategory();
  const select = form.elements.category_id;
  select.replaceChildren(...categoriesOf(form.elements.kind.value).map((category) => el('option', { value: category.id }, category.name)));
  if (selected) select.value = selected;
}

async function openDialog(item) {
  try {
    await loadCategories();
  } catch (error) {
    pageError(error);
    return;
  }
  form.reset();
  clearMessages(form);
  editing = item ?? null;
  $('#rec-title').textContent = item ? 'แก้ไขรายการประจำ' : 'เพิ่มรายการประจำ';
  $('#rec-start-label').textContent = item ? 'ครั้งถัดไป' : 'วันที่ครบรอบครั้งแรก';
  $('#rec-start-hint').textContent = item ? 'ถ้าเลือกวันที่ผ่านมาแล้ว ระบบข้ามไปรอบที่ยังไม่ถึง ไม่ลงย้อนหลัง' : 'เลือกวันนี้ = ลงรายการแรกให้ทันที (ไม่ลงย้อนหลัง)';
  form.elements.start_date.min = item ? '2000-01-01' : today();
  if (item) {
    form.elements.name.value = item.name;
    form.elements.kind.value = item.kind;
    form.elements.amount.value = item.amount;
    form.elements.frequency.value = item.frequency;
    form.elements.start_date.value = item.next_date;
    form.elements.end_date.value = item.end_date ?? '';
    form.elements.is_active.checked = item.is_active;
  } else {
    form.elements.start_date.value = today();
  }
  fillCategories(item?.category_id);
  dialog.showModal();
}

function bodyOf(item, patch = {}) {
  return {
    name: item.name, kind: item.kind, amount: item.amount, frequency: item.frequency, category_id: item.category_id,
    start_date: item.next_date, end_date: item.end_date ?? '', is_active: item.is_active, ...patch,
  };
}

handleForm(form, async (data) => {
  const body = {
    ...data,
    is_active: form.elements.is_active.checked,
    category_id: needsCategory() ? data.category_id : undefined,
  };
  if (editing) await api('PUT', `/finance/recurring/${editing.id}`, body);
  else await api('POST', '/finance/recurring', body);
  dialog.close();
  await load();
});
form.elements.kind.addEventListener('change', () => fillCategories());
dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());

const STATUS = { paused: ['หยุดอยู่', 'badge'], ended: ['สิ้นสุดแล้ว', 'badge'] };
const POSITIVE = { income: true, withdraw: true };

function card(item) {
  const [statusText, statusClass] = STATUS[item.status] ?? [];
  const nextText = item.status === 'active'
    ? `ครั้งถัดไป ${shortDate(item.next_date)}${item.end_date ? ` · สิ้นสุด ${shortDate(item.end_date)}` : ''}`
    : item.status === 'ended' ? `สิ้นสุด ${shortDate(item.end_date)}` : `ครั้งถัดไป ${shortDate(item.next_date)} (เมื่อเปิดใช้)`;
  return el('article', { class: 'card debt-card' },
    el('div', { class: 'debt-head' },
      el('strong', {}, item.name),
      el('span', { class: 'badge' }, FREQUENCY[item.frequency]),
      statusText && el('span', { class: statusClass }, statusText)),
    el('div', { class: 'debt-nums' },
      el('span', { class: `amount ${POSITIVE[item.kind] ? 'pos' : item.kind === 'expense' ? 'neg' : 'flat'}` }, `${POSITIVE[item.kind] ? '+' : '−'}${money(item.amount)} บาท`),
      el('span', { class: 'muted' }, [KINDS[item.kind], item.category_name].filter(Boolean).join(' · ')),
      el('span', { class: 'muted' }, nextText)),
    el('div', { class: 'debt-actions' },
      el('button', { type: 'button', onclick: () => act(() => openDialog(item)) }, 'แก้ไข'),
      item.status !== 'ended' && el('button', { type: 'button', onclick: () => act(async () => {
        await api('PUT', `/finance/recurring/${item.id}`, bodyOf(item, { is_active: !item.is_active }));
        await load();
      }) }, item.is_active ? 'หยุดชั่วคราว' : 'เปิดใช้'),
      el('button', { type: 'button', onclick: () => act(async () => {
        if (!window.confirm(`ลบรายการประจำ "${item.name}" ใช่ไหม รายการที่ลงไปแล้วจะยังอยู่`)) return;
        await api('DELETE', `/finance/recurring/${item.id}`);
        await load();
      }) }, 'ลบ')));
}

function tile(label, value, tone = '') {
  return el('div', {}, el('dt', {}, label), el('dd', { class: tone }, money(value), el('small', {}, ' บาท/เดือน')));
}

function render(data) {
  if (!data) return;
  $('#rec-tiles').replaceChildren(
    tile('รายจ่ายประจำ (เฉลี่ย)', data.summary.monthly_expense, 'neg'),
    tile('รายรับประจำ (เฉลี่ย)', data.summary.monthly_income, 'pos'),
    tile('ออมประจำ (เฉลี่ย)', data.summary.monthly_saving),
  );
  $('#rec-list').replaceChildren(...(data.recurring.length
    ? data.recurring.map(card)
    : [el('p', { class: 'card muted' }, 'ยังไม่มีรายการประจำ เช่น ค่าเช่าบ้าน ค่าอินเทอร์เน็ต เงินเดือน')]));
  icons();
}

const load = latestOnly(async () => {
  pageError();
  try {
    return await api('GET', '/finance/recurring');
  } catch (error) {
    pageError(error);
    return null;
  }
}, render);

export const showRecurring = () => load();
$('#rec-new').addEventListener('click', () => act(() => openDialog()));
