const bodyService = require('../services/bodyService');
const { parseId } = require('../utils/foodValidators');
const { parseBodyMetric } = require('../utils/healthValidators');

async function list(req, res) {
  res.json(await bodyService.list(req.session.userId));
}

async function create(req, res) {
  res.status(201).json({ metric: await bodyService.create(req.session.userId, parseBodyMetric(req.body ?? {})) });
}

async function update(req, res) {
  const id = parseId(req.params.id);
  res.json({ metric: await bodyService.update(req.session.userId, id, parseBodyMetric(req.body ?? {})) });
}

async function remove(req, res) {
  await bodyService.remove(req.session.userId, parseId(req.params.id));
  res.status(204).end();
}

module.exports = { list, create, update, remove };
