// หนี้สิน: ยอด วันครบกำหนด การชำระ (เลือกบันทึกเป็นรายรับ/จ่ายคู่กันได้)
import { api } from '../../api.js';
import { $, el, icons, iconButton, money, shortDate, today, latestOnly, pageError, act, handleForm, clearMessages } from '../../ui.js';

const DIRECTION = { owe: 'ฉันเป็นหนี้เขา', lent: 'เขาเป็นหนี้ฉัน' };

export function dueText(debt) {
  if (debt.status === 'paid') return 'ชำระครบแล้ว';
  if (!debt.due_date) return 'ไม่ระบุวันครบกำหนด';
  const days = debt.days_until_due;
  const when = days < 0 ? `เลยกำหนด ${-days} วัน` : days === 0 ? 'ครบกำหนดวันนี้' : `อีก ${days} วัน`;
  return `ครบกำหนด ${shortDate(debt.due_date)} (${when})`;
}

// ---------- หน้าต่างเพิ่ม/แก้หนี้ ----------
const debtDialog = $('#debt-dialog');
const debtForm = $('#debt-form');
let editingDebt = null;

function openDebtDialog(debt) {
  debtForm.reset();
  clearMessages(debtForm);
  editingDebt = debt?.id ?? null;
  $('#debt-title').textContent = debt ? 'แก้ไขหนี้' : 'เพิ่มหนี้';
  if (debt) {
    for (const name of ['direction', 'party', 'principal', 'due_date', 'note']) debtForm.elements[name].value = debt[name] ?? '';
  }
  debtDialog.showModal();
}

handleForm(debtForm, async (data) => {
  if (editingDebt) await api('PUT', `/finance/debts/${editingDebt}`, data);
  else await api('POST', '/finance/debts', data);
  debtDialog.close();
  await load();
});

// ---------- หน้าต่างชำระ ----------
const payDialog = $('#pay-dialog');
const payForm = $('#pay-form');
let payingDebt = null;

function openPayDialog(debt) {
  payForm.reset();
  clearMessages(payForm);
  payingDebt = debt;
  const lent = debt.direction === 'lent';
  $('#pay-title').textContent = lent ? 'รับชำระคืน' : 'ชำระหนี้';
  $('#pay-info').textContent = `${debt.party} · คงเหลือ ${money(debt.remaining)} บาท`;
  $('#pay-record-label').textContent = lent ? 'บันทึกเป็นรายรับในบัญชีด้วย' : 'บันทึกเป็นรายจ่ายในบัญชีด้วย';
  payForm.elements.amount.value = debt.remaining;
  payForm.elements.pay_date.max = today();
  payForm.elements.pay_date.value = today();
  payDialog.showModal();
}

handleForm(payForm, async (data) => {
  await api('POST', `/finance/debts/${payingDebt.id}/payments`, {
    amount: data.amount,
    pay_date: data.pay_date,
    note: data.note,
    record_transaction: payForm.elements.record_transaction.checked,
  });
  payDialog.close();
  await load();
});

for (const dialog of [debtDialog, payDialog]) {
  dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
}

// ---------- รายการหนี้ ----------
const STATUS_BADGE = { overdue: ['เกินกำหนด', 'badge danger'], paid: ['ครบแล้ว', 'badge accent'] };

function paymentRow(payment) {
  return el('li', {},
    el('span', { class: 'grow' }, `${money(payment.amount)} บาท`,
      el('small', { class: 'muted block' }, [shortDate(payment.pay_date), payment.recorded ? 'บันทึกในบัญชีแล้ว' : '', payment.note].filter(Boolean).join(' · '))),
    iconButton('trash-2', 'ลบรายการชำระ', () => act(async () => {
      const extra = payment.recorded ? ' (รายรับ/จ่ายที่บันทึกคู่กันจะถูกลบด้วย)' : '';
      if (!window.confirm(`ลบการชำระ ${money(payment.amount)} บาท ใช่ไหม${extra}`)) return;
      await api('DELETE', `/finance/debt-payments/${payment.id}`);
      await load();
    })));
}

function card(debt) {
  const percent = Math.min(100, Math.round((debt.paid / debt.principal) * 100));
  const fill = el('span');
  fill.style.width = `${percent}%`;
  const [badgeText, badgeClass] = STATUS_BADGE[debt.status] ?? [];
  const lent = debt.direction === 'lent';

  return el('article', { class: 'card debt-card' },
    el('div', { class: 'debt-head' },
      el('strong', {}, debt.party),
      el('span', { class: 'badge' }, DIRECTION[debt.direction]),
      badgeText && el('span', { class: badgeClass }, badgeText)),
    el('p', { class: debt.status === 'overdue' ? 'amount neg' : 'muted' }, dueText(debt)),
    el('div', { class: 'debt-nums' },
      el('span', {}, `ยอดหนี้ ${money(debt.principal)}`),
      el('span', {}, `${lent ? 'รับคืนแล้ว' : 'ชำระแล้ว'} ${money(debt.paid)}`),
      el('strong', {}, `คงเหลือ ${money(debt.remaining)} บาท`)),
    el('div', { class: 'track', role: 'progressbar', 'aria-label': 'ความคืบหน้า', 'aria-valuenow': percent, 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill),
    debt.note && el('p', { class: 'muted note' }, debt.note),
    el('div', { class: 'debt-actions' },
      debt.status !== 'paid' && el('button', { type: 'button', class: 'primary', onclick: () => openPayDialog(debt) }, lent ? 'รับชำระคืน' : 'ชำระหนี้'),
      el('button', { type: 'button', onclick: () => openDebtDialog(debt) }, 'แก้ไข'),
      el('button', { type: 'button', onclick: () => act(async () => {
        const extra = debt.payments.length ? ' ประวัติการชำระจะถูกลบด้วย (รายรับ/จ่ายในบัญชียังอยู่)' : '';
        if (!window.confirm(`ลบหนี้ของ "${debt.party}" ใช่ไหม${extra}`)) return;
        await api('DELETE', `/finance/debts/${debt.id}`);
        await load();
      }) }, 'ลบ')),
    debt.payments.length > 0 && el('details', {},
      el('summary', {}, `ประวัติการชำระ (${debt.payments.length})`),
      el('ul', { class: 'list' }, debt.payments.map(paymentRow))));
}

function tile(label, text, tone = '') {
  return el('div', {}, el('dt', {}, label), el('dd', { class: tone }, text));
}

function render(data) {
  if (!data) return;
  const { summary } = data;
  $('#debt-tiles').replaceChildren(
    tile('ฉันต้องจ่าย', money(summary.owe_remaining), summary.owe_remaining > 0 ? 'neg' : ''),
    tile('เขาต้องจ่ายฉัน', money(summary.lent_remaining), summary.lent_remaining > 0 ? 'pos' : ''),
    tile('เกินกำหนด', `${summary.overdue_count} รายการ`, summary.overdue_count ? 'neg' : ''),
    tile('ครบใน 7 วัน', `${summary.due_soon_count} รายการ`),
  );
  const filter = $('#debt-filter').value;
  const shown = data.debts.filter((debt) => filter === 'all' || (filter === 'paid') === (debt.status === 'paid'));
  $('#debt-list').replaceChildren(...(shown.length
    ? shown.map(card)
    : [el('p', { class: 'card muted' }, filter === 'paid' ? 'ยังไม่มีหนี้ที่ชำระครบ' : 'ไม่มีหนี้ค้างอยู่')]));
  icons();
}

const load = latestOnly(async () => {
  pageError();
  try {
    return await api('GET', '/finance/debts');
  } catch (error) {
    pageError(error);
    return null;
  }
}, render);

export const showDebts = () => load();

$('#debt-filter').addEventListener('change', load);
$('#debt-new').addEventListener('click', () => openDebtDialog());
