const waterService = require('../services/waterService');
const { dateOrToday, parseId } = require('../utils/foodValidators');
const { parseWaterLog, parseWaterUpdate } = require('../utils/healthValidators');

async function list(req, res) {
  res.json(await waterService.getDay(req.session.userId, dateOrToday(req.query.date)));
}

async function create(req, res) {
  res.status(201).json({ log: await waterService.createLog(req.session.userId, parseWaterLog(req.body ?? {})) });
}

async function update(req, res) {
  const id = parseId(req.params.id);
  res.json({ log: await waterService.updateLog(req.session.userId, id, parseWaterUpdate(req.body ?? {})) });
}

async function remove(req, res) {
  await waterService.deleteLog(req.session.userId, parseId(req.params.id));
  res.status(204).end();
}

module.exports = { list, create, update, remove };
