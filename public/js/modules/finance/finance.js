// ภาพรวมการเงิน: สรุปรายวัน/สัปดาห์/เดือน เงินคงเหลือ เงินเก็บ และหนี้ที่ใกล้ครบกำหนด
import { api } from '../../api.js';
import { $, el, icons, money, shortDate, today, latestOnly, pageError, act } from '../../ui.js';
import { groupedBarChart } from '../../charts.js';
import { openTxDialog, KINDS } from './finance-tx.js';
import { dueText } from './finance-debts.js';

const OTHER = 'อื่นๆ';
const monthName = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', month: 'long', year: 'numeric' });
let period = 'month';
let date = today();

function tile(label, value, tone = '') {
  return el('div', {}, el('dt', {}, label), el('dd', { class: tone }, money(value), el('small', {}, ' บาท')));
}

// ---------- บันทึกในหมวด "อื่นๆ" ----------
const noteDialog = $('#fin-note-dialog');

function showNote(tx) {
  const field = (label, value) => el('div', {}, el('dt', {}, label), el('dd', {}, value));
  $('#fin-note-body').replaceChildren(
    field('วันที่', shortDate(tx.tx_date)),
    field('ประเภท', KINDS[tx.kind]),
    field('หมวดหมู่', tx.category_name),
    field('จำนวนเงิน', `${money(tx.amount)} บาท`));
  $('#fin-note-text').textContent = tx.note || 'ไม่มีบันทึกเพิ่มเติม';
  const edit = $('#fin-note-edit');
  edit.hidden = tx.from_debt; // รายการจากหนี้แก้ที่หน้าหนี้สิน
  edit.onclick = () => {
    noteDialog.close();
    act(() => openTxDialog({ tx, saved: () => load(date, period) }));
  };
  noteDialog.showModal();
}

function noteRow(tx) {
  return el('li', {},
    el('button', { type: 'button', class: 'note-row', onclick: () => showNote(tx) },
      el('span', { class: 'grow' },
        el('span', { class: tx.note ? 'note-text' : 'note-text muted' }, tx.note || 'ไม่มีบันทึก'),
        el('small', { class: 'muted block' }, shortDate(tx.tx_date))),
      el('span', { class: 'amount flat' }, money(tx.amount))));
}

function categoryRow(item) {
  const fill = el('span');
  fill.style.width = `${item.percent}%`;
  return el('li', { class: 'cat-row' },
    el('span', { class: 'grow' }, item.name, el('small', { class: 'muted' }, ` ${item.percent}%`)),
    el('span', { class: 'amount flat' }, money(item.total)),
    el('div', { class: 'track', 'aria-hidden': 'true' }, fill),
    item.entries?.length && el('ul', { class: 'note-list', 'aria-label': `บันทึกในหมวด ${item.name}` }, item.entries.map(noteRow)));
}

function fillCategories(target, items, empty) {
  target.replaceChildren(...(items.length ? items.map(categoryRow) : [el('li', { class: 'muted' }, empty)]));
}

function rangeText({ from, to }) {
  if (period === 'day') return shortDate(from);
  if (period === 'week') return `${shortDate(from)} – ${shortDate(to)}`;
  return monthName.format(new Date(`${from}T00:00:00Z`));
}

function render(result) {
  if (!result) return;
  const { summary, debts } = result;
  const { totals, position } = summary;

  $('#fin-range').textContent = rangeText(summary);
  $('#fin-tiles').replaceChildren(
    tile('รายรับ', totals.income, 'pos'),
    tile('รายจ่าย', totals.expense, 'neg'),
    tile('รายรับ − รายจ่าย', totals.net, totals.net < 0 ? 'neg' : 'pos'),
    tile('ออมสุทธิ', Math.round((totals.saving - totals.withdraw) * 100) / 100),
  );

  const asOf = summary.to >= today() ? 'ตอนนี้' : `สิ้นวันที่ ${shortDate(summary.to)}`;
  $('#fin-position').replaceChildren(
    el('p', { class: `big ${position.balance < 0 ? 'amount neg' : ''}` }, money(position.balance), el('small', {}, ` บาท เงินคงเหลือ ณ ${asOf}`)),
    el('dl', { class: 'calc' },
      el('div', {}, el('dt', {}, 'เงินเก็บ'), el('dd', {}, money(position.savings))),
      el('div', {}, el('dt', {}, 'รวมทั้งหมด'), el('dd', {}, money(position.total)))),
    el('p', { class: 'muted note' }, 'คงเหลือ = รายรับ − รายจ่าย − เงินที่ย้ายไปออม + เงินที่ถอนกลับ นับสะสมตั้งแต่รายการแรก'));

  const watch = debts.debts.filter((debt) => debt.status === 'overdue' || (debt.status === 'open' && debt.days_until_due !== null && debt.days_until_due <= 7));
  $('#fin-due').replaceChildren(...(watch.length
    ? watch.slice(0, 5).map((debt) => el('li', {},
      el('span', { class: 'grow' }, debt.party, el('small', { class: debt.status === 'overdue' ? 'amount neg block' : 'muted block' }, dueText(debt))),
      el('span', { class: 'amount flat' }, `${debt.direction === 'lent' ? '+' : '−'}${money(debt.remaining)}`)))
    : [el('li', { class: 'muted' }, 'ไม่มีหนี้ที่เกินกำหนดหรือใกล้ครบกำหนด')]));

  fillCategories($('#fin-expense-cats'), summary.expense_by_category, 'ยังไม่มีรายจ่ายในช่วงนี้');
  fillCategories($('#fin-income-cats'), summary.income_by_category, 'ยังไม่มีรายรับในช่วงนี้');

  $('#fin-chart-card').hidden = period === 'day';
  if (period !== 'day') {
    groupedBarChart($('#fin-chart'), {
      labels: summary.series.map((day) => (period === 'week' ? shortDate(day.date) : String(Number(day.date.slice(8))))),
      series: [
        { label: 'รายรับ', values: summary.series.map((day) => day.income), color: '--accent' },
        { label: 'รายจ่าย', values: summary.series.map((day) => day.expense), color: '--danger' },
      ],
      unit: 'บาท',
    });
  }
  icons();
}

const load = latestOnly(async (day, selected) => {
  pageError();
  try {
    const [summary, debts] = await Promise.all([
      api('GET', `/finance/summary?period=${selected}&date=${day}`),
      api('GET', '/finance/debts'),
    ]);
    // รายการในหมวด "อื่นๆ" ของช่วงเดียวกัน เพื่อแสดงบันทึกใต้หมวด
    const others = [...summary.expense_by_category, ...summary.income_by_category]
      .filter((item) => item.name === OTHER && item.category_id);
    await Promise.all(others.map(async (item) => {
      const query = new URLSearchParams({ from: summary.from, to: summary.to, category_id: item.category_id });
      item.entries = (await api('GET', `/finance/transactions?${query}`)).transactions;
    }));
    return { summary, debts };
  } catch (error) {
    pageError(error);
    return null;
  }
}, render);

function markPeriod() {
  $('#fin-period').querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.span === period));
  });
}

export function showFinance(day) {
  date = day;
  markPeriod();
  return load(date, period);
}

$('#fin-period').addEventListener('click', (event) => {
  const next = event.target.closest('button')?.dataset.span;
  if (!next || next === period) return;
  period = next;
  markPeriod();
  load(date, period);
});
noteDialog.querySelector('[data-close]').addEventListener('click', () => noteDialog.close());
$('#fin-add').addEventListener('click', () => act(() => openTxDialog({ saved: () => load(date, period) })));
