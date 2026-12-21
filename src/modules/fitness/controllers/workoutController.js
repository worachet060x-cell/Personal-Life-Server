const service = require('../services/workoutService');
const HttpError = require('../../../utils/httpError');
const { parseId, parseDate } = require('../utils/foodValidators');
const { addDays, bangkokDate } = require('../../../utils/date');
const { text } = require('../../../utils/validators');
const { MUSCLE_GROUPS, parseExercise, parsePlan, parseSession } = require('../utils/workoutValidators');

const one = (value) => (typeof value === 'string' ? value : undefined);
const userId = (req) => req.session.userId;

async function listExercises(req, res) {
  const q = text(one(req.query.q) ?? '').slice(0, 100);
  const muscle = one(req.query.muscle);
  if (muscle && !MUSCLE_GROUPS.includes(muscle)) throw new HttpError(400, 'กลุ่มกล้ามเนื้อไม่ถูกต้อง');
  res.json({ exercises: await service.listExercises(userId(req), { q, muscle, mine: one(req.query.filter) === 'mine' }) });
}
async function createExercise(req, res) {
  res.status(201).json({ exercise: await service.createExercise(userId(req), parseExercise(req.body ?? {})) });
}
async function updateExercise(req, res) {
  const id = parseId(req.params.id);
  res.json({ exercise: await service.updateExercise(userId(req), id, parseExercise(req.body ?? {})) });
}
async function removeExercise(req, res) {
  await service.deleteExercise(userId(req), parseId(req.params.id));
  res.status(204).end();
}

async function listPlans(req, res) {
  res.json({ plans: await service.listPlans(userId(req)) });
}
async function createPlan(req, res) {
  res.status(201).json({ plan: await service.createPlan(userId(req), parsePlan(req.body ?? {})) });
}
async function updatePlan(req, res) {
  const id = parseId(req.params.id);
  res.json({ plan: await service.updatePlan(userId(req), id, parsePlan(req.body ?? {})) });
}
async function removePlan(req, res) {
  await service.deletePlan(userId(req), parseId(req.params.id));
  res.status(204).end();
}

async function listSessions(req, res) {
  const to = req.query.to === undefined ? bangkokDate() : parseDate(one(req.query.to), 'to');
  const from = req.query.from === undefined ? addDays(to, -30) : parseDate(one(req.query.from), 'from');
  if (from > to || addDays(from, 366) < to) throw new HttpError(400, 'ช่วงวันที่ไม่ถูกต้อง (ไม่เกิน 366 วัน)');
  res.json({ from, to, workouts: await service.listSessions(userId(req), from, to) });
}
async function getSession(req, res) {
  res.json({ workout: await service.getSession(userId(req), parseId(req.params.id)) });
}
async function createSession(req, res) {
  res.status(201).json({ workout: await service.createSession(userId(req), parseSession(req.body ?? {})) });
}
async function updateSession(req, res) {
  const id = parseId(req.params.id);
  res.json({ workout: await service.updateSession(userId(req), id, parseSession(req.body ?? {})) });
}
async function removeSession(req, res) {
  await service.deleteSession(userId(req), parseId(req.params.id));
  res.status(204).end();
}
async function records(req, res) {
  res.json({ records: await service.personalRecords(userId(req)) });
}

module.exports = {
  listExercises, createExercise, updateExercise, removeExercise,
  listPlans, createPlan, updatePlan, removePlan,
  listSessions, getSession, createSession, updateSession, removeSession, records,
};
