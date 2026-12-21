// โมดูล Finance: ลงทะเบียนหน้าและเมนูของแอปนี้
import { showFinance } from './finance.js';
import { showTransactions } from './finance-tx.js';
import { showDebts } from './finance-debts.js';
import { showRecurring } from './finance-recurring.js';

export default {
  id: 'finance',
  title: 'Finance',
  icon: 'wallet',
  description: 'รายรับ-รายจ่าย รายการประจำ เงินเก็บ และหนี้สิน',
  pages: {
    finance: { title: 'ภาพรวมการเงิน', section: 'finance-page', icon: 'wallet', dated: true, load: (ctx) => showFinance(ctx.date) },
    'finance-transactions': { title: 'รายรับ-รายจ่าย', section: 'finance-transactions-page', icon: 'receipt-text', load: () => showTransactions() },
    'finance-recurring': { title: 'รายการประจำ', section: 'finance-recurring-page', icon: 'repeat', load: () => showRecurring() },
    'finance-debts': { title: 'หนี้สิน', section: 'finance-debts-page', icon: 'hand-coins', load: () => showDebts() },
  },
};
