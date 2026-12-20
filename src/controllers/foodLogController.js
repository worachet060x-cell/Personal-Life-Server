const foodLogService = require('../services/foodLogService');
const v = require('../utils/foodValidators');

async function list(req, res) {
  const date = v.dateOrToday(req.query.date);
  res.json({ date, logs: await foodLogService.listLogs(req.session.userId, date) });
}

async function create(req, res) {
  const log = await foodLogService.createLog(req.session.userId, v.parseNewLog(req.body ?? {}));
  res.status(201).json({ log });
}

async function update(req, res) {
  const id = v.parseId(req.params.id);
  res.json({ log: await foodLogService.updateLog(req.session.userId, id, v.parseLogUpdate(req.body ?? {})) });
}

async function remove(req, res) {
  await foodLogService.deleteLog(req.session.userId, v.parseId(req.params.id));
  res.status(204).end();
}

module.exports = { list, create, update, remove };
