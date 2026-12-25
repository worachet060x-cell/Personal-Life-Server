const analyticsService = require('../services/analyticsService');
const { parseRange } = require('../validators/activityValidator');
const { bangkokDate } = require('../../../utils/date');

async function dashboard(req, res) {
  const today = bangkokDate();
  const range = parseRange(req.query, today);
  res.json(await analyticsService.getDashboard(req.session.userId, range, today));
}

module.exports = { dashboard };
