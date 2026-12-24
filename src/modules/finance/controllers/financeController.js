const finance = require('../services/financeService');
const { parseId } = require('../../../utils/validators');
const v = require('../utils/financeValidators');

const userOf = (req) => req.session.userId;
const body = (req) => req.body ?? {};

module.exports = {
  async listCategories(req, res) {
    res.json({ categories: await finance.listCategories(userOf(req)) });
  },
  async createCategory(req, res) {
    res.status(201).json({ category: await finance.createCategory(userOf(req), v.parseCategory(body(req), { withKind: true })) });
  },
  async renameCategory(req, res) {
    const id = parseId(req.params.id);
    res.json({ category: await finance.renameCategory(userOf(req), id, v.parseCategory(body(req), { withKind: false })) });
  },
  async removeCategory(req, res) {
    await finance.deleteCategory(userOf(req), parseId(req.params.id));
    res.status(204).end();
  },

  async listTransactions(req, res) {
    res.json(await finance.listTransactions(userOf(req), v.parseTransactionQuery(req.query)));
  },
  async createTransaction(req, res) {
    res.status(201).json({ transaction: await finance.createTransaction(userOf(req), v.parseTransaction(body(req))) });
  },
  async updateTransaction(req, res) {
    const id = parseId(req.params.id);
    res.json({ transaction: await finance.updateTransaction(userOf(req), id, v.parseTransaction(body(req))) });
  },
  async removeTransaction(req, res) {
    await finance.deleteTransaction(userOf(req), parseId(req.params.id));
    res.status(204).end();
  },

  async getImage(req, res) {
    const image = await finance.getImage(userOf(req), parseId(req.params.id));
    res.type('image/jpeg').send(image);
  },
  async putImage(req, res) {
    const id = parseId(req.params.id);
    await finance.saveImage(userOf(req), id, v.parseImage(req.body));
    res.status(204).end();
  },
  async removeImage(req, res) {
    await finance.deleteImage(userOf(req), parseId(req.params.id));
    res.status(204).end();
  },

  async summary(req, res) {
    res.json(await finance.getSummary(userOf(req), v.parseSummaryQuery(req.query)));
  },

  async listRecurring(req, res) {
    res.json(await finance.listRecurring(userOf(req)));
  },
  async createRecurring(req, res) {
    res.status(201).json({ recurring: await finance.createRecurring(userOf(req), v.parseRecurring(body(req))) });
  },
  async updateRecurring(req, res) {
    const id = parseId(req.params.id);
    res.json({ recurring: await finance.updateRecurring(userOf(req), id, v.parseRecurring(body(req))) });
  },
  async removeRecurring(req, res) {
    await finance.deleteRecurring(userOf(req), parseId(req.params.id));
    res.status(204).end();
  },

  async listDebts(req, res) {
    res.json(await finance.listDebts(userOf(req)));
  },
  async createDebt(req, res) {
    res.status(201).json({ debt: await finance.createDebt(userOf(req), v.parseDebt(body(req))) });
  },
  async updateDebt(req, res) {
    const id = parseId(req.params.id);
    res.json({ debt: await finance.updateDebt(userOf(req), id, v.parseDebt(body(req))) });
  },
  async removeDebt(req, res) {
    await finance.deleteDebt(userOf(req), parseId(req.params.id));
    res.status(204).end();
  },
  async addPayment(req, res) {
    const id = parseId(req.params.id);
    res.status(201).json({ payment: await finance.addPayment(userOf(req), id, v.parsePayment(body(req))) });
  },
  async removePayment(req, res) {
    await finance.deletePayment(userOf(req), parseId(req.params.id));
    res.status(204).end();
  },
};
