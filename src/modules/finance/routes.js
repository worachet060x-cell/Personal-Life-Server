// Finance: บัญชีรายรับ-รายจ่าย เงินเก็บ หนี้ (และรายการประจำ)
// เรียกหลัง requireAuth แล้ว ทุก route จึงต้อง login โดยอัตโนมัติ
const finance = require('./controllers/financeController');

module.exports = function registerFinance(router) {
  router.get('/finance/categories', finance.listCategories);
  router.post('/finance/categories', finance.createCategory);
  router.put('/finance/categories/:id', finance.renameCategory);
  router.delete('/finance/categories/:id', finance.removeCategory);
  router.get('/finance/transactions', finance.listTransactions);
  router.post('/finance/transactions', finance.createTransaction);
  router.put('/finance/transactions/:id', finance.updateTransaction);
  router.delete('/finance/transactions/:id', finance.removeTransaction);
  router.get('/finance/summary', finance.summary);
  router.get('/finance/recurring', finance.listRecurring);
  router.post('/finance/recurring', finance.createRecurring);
  router.put('/finance/recurring/:id', finance.updateRecurring);
  router.delete('/finance/recurring/:id', finance.removeRecurring);
  router.get('/finance/debts', finance.listDebts);
  router.post('/finance/debts', finance.createDebt);
  router.put('/finance/debts/:id', finance.updateDebt);
  router.delete('/finance/debts/:id', finance.removeDebt);
  router.post('/finance/debts/:id/payments', finance.addPayment);
  router.delete('/finance/debt-payments/:id', finance.removePayment);
};
