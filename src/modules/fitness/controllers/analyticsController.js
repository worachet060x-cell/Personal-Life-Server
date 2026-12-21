const analyticsService = require('../services/analyticsService');
const workoutAnalytics = require('../services/workoutAnalyticsService');
const { parseId } = require('../utils/foodValidators');
const HttpError = require('../../../utils/httpError');
const { bangkokDate, addDays } = require('../../../utils/date');
const { dateOrToday, parseDate } = require('../utils/foodValidators');

const MAX_DAYS = 366;

/** ไม่ส่ง from = 30 วันล่าสุด */
function parseRange(query) {
  const to = dateOrToday(query.to);
  const from = query.from ? parseDate(query.from, 'from') : addDays(to, -29);
  if (from > to || from < addDays(to, -(MAX_DAYS - 1))) {
    throw new HttpError(400, `ช่วงวันที่ต้องเรียงจากเก่าไปใหม่ และไม่เกิน ${MAX_DAYS} วัน`);
  }
  return { from, to };
}

async function summary(req, res) {
  const { from, to } = parseRange(req.query);
  res.json(await analyticsService.getSummary(req.session.userId, from, to));
}

async function workouts(req, res) {
  const { from, to } = parseRange(req.query);
  res.json(await workoutAnalytics.getSummary(req.session.userId, from, to));
}

async function exerciseProgress(req, res) {
  const id = parseId(req.params.id);
  const { from, to } = parseRange(req.query);
  res.json(await workoutAnalytics.getExerciseProgress(req.session.userId, id, from, to));
}

async function weekly(req, res) {
  res.json({ weeks: await analyticsService.getWeekly(req.session.userId, bangkokDate()) });
}

async function monthly(req, res) {
  res.json({ months: await analyticsService.getMonthly(req.session.userId, bangkokDate()) });
}

module.exports = { summary, weekly, monthly, workouts, exerciseProgress };
