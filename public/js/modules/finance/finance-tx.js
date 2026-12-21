// รายรับ-รายจ่าย-ออม + หมวดหมู่ + หน้าต่างเพิ่ม/แก้รายการ (ใช้ร่วมกับหน้าภาพรวม)
import { api } from '../../api.js';
import { $, el, icons, iconButton, money, shortDate, today, latestOnly, pageError, act, handleForm, clearMessages } from '../../ui.js';

export const KINDS = { expense: 'รายจ่าย', income: 'รายรับ', saving: 'ออมเงิน', withdraw: 'ถอนเงินเก็บ' };
const HINTS = {
  expense: 'เงินที่ใช้จ่ายออกไป',
  income: 'เงินที่ได้รับ เช่น เงินเดือน ถ้ามีเงินอยู่ก่อนแล้วให้เพิ่มเป็นรายรับหมวด "ยอดยกมา"',
  saving: 'ย้ายเงินจากเงินคงเหลือไปเก็บ (ไม่นับเป็นรายจ่าย)',
  withdraw: 'ถอนเงินเก็บกลับมาใช้ (ไม่นับเป็นรายรับ)',
};

let categories = [];
export async function loadCategories() {
  categories = (await api('GET', '/finance/categories')).categories;
  return categories;
}
export const categoriesOf = (kind) => categories.filter((category) => category.kind === kind);

// ---------- หน้าต่างเพิ่ม/แก้รายการ ----------
const dialog = $('#tx-dialog');
const form = $('#tx-form');
let kind = 'expense';
let editingId = null;
let onSaved = () => {};

const needsCategory = () => kind === 'income' || kind === 'expense';

function setKind(next, keepCategory) {
  kind = next;
  $('#tx-kinds').querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
  });
  $('#tx-hint').textContent = HINTS[kind];
  $('#tx-category-label').hidden = !needsCategory();
  const select = form.elements.category_id;
  select.replaceChildren(...categoriesOf(kind).map((category) => el('option', { value: category.id }, category.name)));
  if (keepCategory) select.value = keepCategory;
}

/** เปิดเพื่อเพิ่ม หรือแก้ ({ tx }) แล้วเรียก saved() หลังบันทึกสำเร็จ */
export async function openTxDialog({ tx, saved = () => {} } = {}) {
  try {
    await loadCategories();
  } catch (error) {
    pageError(error);
    return;
  }
  form.reset();
  clearMessages(form);
  onSaved = saved;
  editingId = tx?.id ?? null;
  $('#tx-title').textContent = tx ? 'แก้ไขรายการ' : 'เพิ่มรายการ';
  setKind(tx?.kind ?? 'expense', tx?.category_id);
  form.elements.amount.value = tx?.amount ?? '';
  form.elements.tx_date.max = today();
  form.elements.tx_date.value = tx?.tx_date ?? today();
  form.elements.note.value = tx?.note ?? '';
  dialog.showModal();
}

handleForm(form, async (data) => {
  const body = { kind, amount: data.amount, tx_date: data.tx_date, note: data.note };
  if (needsCategory()) body.category_id = data.category_id;
  if (editingId) await api('PUT', `/finance/transactions/${editingId}`, body);
  else await api('POST', '/finance/transactions', body);
  dialog.close();
  await onSaved();
});

$('#tx-kinds').addEventListener('click', (event) => {
  const next = event.target.closest('button')?.dataset.kind;
  if (next) setKind(next);
});
dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());

// ---------- หน้ารายการ ----------
const monthName = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', month: 'long', year: 'numeric' });
const thisMonth = () => today().slice(0, 7);
let month = thisMonth();

function shiftMonth(value, step) {
  const [year, mon] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, mon - 1 + step, 1));
  return date.toISOString().slice(0, 7);
}

const monthBounds = (value) => {
  const [year, mon] = value.split('-').map(Number);
  const last = new Date(Date.UTC(year, mon, 0)).getUTCDate();
  return { from: `${value}-01`, to: `${value}-${String(last).padStart(2, '0')}` };
};

const SIGNED = { income: 1, withdraw: 1, expense: -1, saving: -1 };
const amountClass = (txKind) => ({ income: 'pos', withdraw: 'pos', expense: 'neg', saving: 'flat' })[txKind];
const signText = (txKind, value) => `${SIGNED[txKind] > 0 ? '+' : '−'}${money(value)}`;

function tile(label, value, tone = '') {
  return el('div', {}, el('dt', {}, label), el('dd', { class: tone }, money(value), el('small', {}, ' บาท')));
}

function row(tx) {
  const title = tx.category_name ?? KINDS[tx.kind];
  return el('li', {},
    el('span', { class: 'grow' },
      title,
      tx.from_debt && el('span', { class: 'badge' }, 'จากหนี้'),
      tx.recurring_id && el('span', { class: 'badge' }, 'ประจำ'),
      el('small', { class: 'muted block' }, [shortDate(tx.tx_date), tx.category_name ? KINDS[tx.kind] : '', tx.note].filter(Boolean).join(' · '))),
    el('span', { class: `amount ${amountClass(tx.kind)}` }, signText(tx.kind, tx.amount)),
    !tx.from_debt && iconButton('pencil', 'แก้ไขรายการ', () => act(() => openTxDialog({ tx, saved: reload }))),
    !tx.from_debt && iconButton('trash-2', 'ลบรายการ', () => act(async () => {
      if (!window.confirm(`ลบรายการ ${signText(tx.kind, tx.amount)} บาท ใช่ไหม`)) return;
      await api('DELETE', `/finance/transactions/${tx.id}`);
      await reload();
    })));
}

function renderList(data) {
  if (!data) return;
  const cents = (txKind) => data.transactions.filter((tx) => tx.kind === txKind).reduce((sum, tx) => sum + Math.round(tx.amount * 100), 0) / 100;
  const saved = Math.round((cents('saving') - cents('withdraw')) * 100) / 100;
  $('#ftx-totals').replaceChildren(
    tile('รายรับ', cents('income'), 'pos'),
    tile('รายจ่าย', cents('expense'), 'neg'),
    tile('ออมสุทธิ', saved),
  );
  $('#ftx-list').replaceChildren(...(data.transactions.length
    ? data.transactions.map(row)
    : [el('li', { class: 'muted' }, 'ยังไม่มีรายการในเดือนนี้')]));
  $('#ftx-note').textContent = data.truncated ? 'แสดง 1,000 รายการล่าสุดของเดือนนี้ ยอดรวมด้านบนนับเฉพาะที่แสดง ลองกรองให้แคบลง' : '';
  icons();
}

const loadList = latestOnly(async () => {
  pageError();
  const { from, to } = monthBounds(month);
  const query = new URLSearchParams({ from, to });
  for (const [key, id] of [['kind', '#ftx-kind'], ['category_id', '#ftx-category']]) {
    if ($(id).value) query.set(key, $(id).value);
  }
  try {
    return await api('GET', `/finance/transactions?${query}`);
  } catch (error) {
    pageError(error);
    return null;
  }
}, renderList);

function categoryRow(category) {
  return el('li', {},
    el('span', { class: 'grow' }, category.name, el('small', { class: 'muted block' }, `${category.uses} รายการ`)),
    iconButton('pencil', `เปลี่ยนชื่อ ${category.name}`, () => act(async () => {
      const name = window.prompt('ชื่อหมวดใหม่', category.name);
      if (name === null || name.trim() === category.name) return;
      await api('PUT', `/finance/categories/${category.id}`, { name }).catch((error) => {
        throw new Error(error.fields?.name ?? error.message);
      });
      await refreshCategories();
      await loadList();
    })),
    iconButton('trash-2', `ลบหมวด ${category.name}`, () => act(async () => {
      if (!window.confirm(`ลบหมวด "${category.name}" ใช่ไหม`)) return;
      await api('DELETE', `/finance/categories/${category.id}`);
      await refreshCategories();
    })));
}

async function refreshCategories() {
  await loadCategories();
  for (const [target, kindName] of [['#cat-income', 'income'], ['#cat-expense', 'expense']]) {
    const rows = categoriesOf(kindName).map(categoryRow);
    $(target).replaceChildren(...(rows.length ? rows : [el('li', { class: 'muted' }, 'ยังไม่มีหมวด')]));
  }

  const select = $('#ftx-category');
  const selected = select.value;
  const group = (label, kindName) => el('optgroup', { label }, ...categoriesOf(kindName).map((c) => el('option', { value: c.id }, c.name)));
  select.replaceChildren(el('option', { value: '' }, 'ทุกหมวด'), group('รายจ่าย', 'expense'), group('รายรับ', 'income'));
  select.value = [...select.options].some((option) => option.value === selected) ? selected : '';
  icons();
}

const reload = () => loadList();

function showMonth() {
  $('#ftx-month').textContent = monthName.format(new Date(`${month}-01T00:00:00Z`));
  $('#ftx-next').disabled = month >= thisMonth();
}

export async function showTransactions() {
  showMonth();
  try {
    await refreshCategories();
  } catch (error) {
    pageError(error);
  }
  return loadList();
}

$('#ftx-prev').addEventListener('click', () => { month = shiftMonth(month, -1); showMonth(); loadList(); });
$('#ftx-next').addEventListener('click', () => { if (month < thisMonth()) { month = shiftMonth(month, 1); showMonth(); loadList(); } });
$('#ftx-kind').addEventListener('change', loadList);
$('#ftx-category').addEventListener('change', loadList);
$('#ftx-new').addEventListener('click', () => act(() => openTxDialog({ saved: reload })));

handleForm($('#cat-form'), async (data) => {
  await api('POST', '/finance/categories', data);
  $('#cat-form').elements.name.value = '';
  await refreshCategories();
});
