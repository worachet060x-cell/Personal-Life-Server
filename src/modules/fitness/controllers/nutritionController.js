const goalService = require('../services/goalService');
const dashboardService = require('../services/dashboardService');
const { bangkokDate } = require('../../../utils/date');
const { parseGoal, parseWaterGoal, dateOrToday } = require('../utils/foodValidators');

async function getGoal(req, res) {
  const { userId } = req.session;
  const [goal, calculation] = await Promise.all([
    goalService.getGoal(userId, bangkokDate()),
    goalService.getCalculation(userId),
  ]);
  res.json({ goal, calculation });
}

async function saveGoal(req, res) {
  const goal = await goalService.saveGoal(req.session.userId, parseGoal(req.body ?? {}), { custom: true });
  res.json({ goal });
}

async function applyRecommended(req, res) {
  res.json({ goal: await goalService.applyRecommended(req.session.userId) });
}

async function saveWaterGoal(req, res) {
  const goal = await goalService.saveGoal(req.session.userId, { water_ml: parseWaterGoal(req.body ?? {}) });
  res.json({ goal });
}

async function getDashboard(req, res) {
  res.json(await dashboardService.getDashboard(req.session.userId, dateOrToday(req.query.date)));
}

module.exports = { getGoal, saveGoal, applyRecommended, saveWaterGoal, getDashboard };
