const { bangkokDate, isCalendarDate } = require('../../../utils/date');
const { parseNumber, throwIfInvalid, text } = require('../../../utils/validators');

const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'arms', 'legs', 'core', 'full_body'];
const LIMITS = { days: 14, perDay: 30, sets: 50, sessionExercises: 40 };

const wholeNumber = (value, min, max) => {
  const number = parseNumber(value, min, max);
  return number !== undefined && Number.isInteger(number) ? number : undefined;
};
const array = (value) => (Array.isArray(value) ? value : []);
const count = (value) => (Array.isArray(value) ? value.length : 0);

function parseExercise(body) {
  const name = text(body.name);
  const equipment = text(body.equipment);
  const fields = {};
  if (!name || [...name].length > 150) fields.name = 'ใส่ชื่อไม่เกิน 150 ตัวอักษร';
  if (!MUSCLE_GROUPS.includes(body.muscle_group)) fields.muscle_group = 'เลือกกลุ่มกล้ามเนื้อ';
  if ([...equipment].length > 40) fields.equipment = 'ไม่เกิน 40 ตัวอักษร';
  throwIfInvalid(fields);
  return { name, muscle_group: body.muscle_group, equipment: equipment || null };
}

function parsePlan(body) {
  const name = text(body.name);
  const fields = {};
  if (!name || [...name].length > 100) fields.name = 'ใส่ชื่อแผนไม่เกิน 100 ตัวอักษร';
  if (!count(body.days) || body.days.length > LIMITS.days) fields.days = `ใส่ 1-${LIMITS.days} วัน`;

  const days = array(body.days).slice(0, LIMITS.days).map((day, index) => {
    const dayName = text(day?.name);
    if (!dayName || [...dayName].length > 100) fields.days = `วันที่ ${index + 1}: ใส่ชื่อไม่เกิน 100 ตัวอักษร`;
    const weekday = day?.weekday === null || day?.weekday === '' || day?.weekday === undefined ? null : wholeNumber(day.weekday, 1, 7);
    if (weekday === undefined) fields.days = `วันที่ ${index + 1}: วันในสัปดาห์ไม่ถูกต้อง`;
    if (count(day?.exercises) > LIMITS.perDay) fields.days = `วันที่ ${index + 1}: ท่าเกิน ${LIMITS.perDay}`;

    const exercises = array(day?.exercises).slice(0, LIMITS.perDay).map((item) => {
      const exerciseId = wholeNumber(item?.exercise_id, 1, 4294967295);
      const sets = wholeNumber(item?.target_sets, 1, LIMITS.sets);
      const reps = text(item?.target_reps === undefined ? '10' : String(item.target_reps));
      const rest = wholeNumber(item?.rest_seconds ?? 90, 0, 3600);
      if (!exerciseId || !sets || !/^\d{1,3}(-\d{1,3})?$/.test(reps) || rest === undefined) {
        fields.days = `วันที่ ${index + 1}: ข้อมูลท่าไม่ถูกต้อง (เซ็ต 1-${LIMITS.sets}, ครั้ง เช่น 10 หรือ 8-12)`;
      }
      return { exercise_id: exerciseId, target_sets: sets, target_reps: reps, rest_seconds: rest };
    });
    return { name: dayName, weekday, exercises };
  });
  throwIfInvalid(fields);
  return { name, days };
}

function parseSession(body) {
  const fields = {};
  const name = text(body.name);
  const notes = text(body.notes);
  if (!name || [...name].length > 100) fields.name = 'ใส่ชื่อไม่เกิน 100 ตัวอักษร';
  if ([...notes].length > 500) fields.notes = 'ไม่เกิน 500 ตัวอักษร';
  if (!isCalendarDate(body.log_date) || body.log_date < '2000-01-01' || body.log_date > bangkokDate()) {
    fields.log_date = 'วันที่ไม่ถูกต้องหรือเป็นวันในอนาคต';
  }
  let planDayId = null;
  if (body.plan_day_id !== null && body.plan_day_id !== undefined && body.plan_day_id !== '') {
    planDayId = wholeNumber(body.plan_day_id, 1, 4294967295);
    if (!planDayId) fields.plan_day_id = 'ไม่ถูกต้อง';
  }
  if (!count(body.exercises) || body.exercises.length > LIMITS.sessionExercises) {
    fields.exercises = `ใส่ 1-${LIMITS.sessionExercises} ท่า`;
  }

  const exercises = array(body.exercises).slice(0, LIMITS.sessionExercises).map((item, index) => {
    const exerciseId = wholeNumber(item?.exercise_id, 1, 4294967295);
    if (!exerciseId) fields.exercises = `ท่าที่ ${index + 1} ไม่ถูกต้อง`;
    if (!count(item?.sets) || item.sets.length > LIMITS.sets) fields.exercises = `ท่าที่ ${index + 1}: ใส่ 1-${LIMITS.sets} เซ็ต`;
    const sets = array(item?.sets).slice(0, LIMITS.sets).map((set) => {
      const reps = wholeNumber(set?.reps, 1, 1000);
      const blank = set?.weight_kg === null || set?.weight_kg === undefined || set?.weight_kg === '';
      const weight = blank ? null : parseNumber(set.weight_kg, 0, 1000);
      if (!reps || weight === undefined) fields.exercises = `ท่าที่ ${index + 1}: ครั้ง 1-1000 และน้ำหนัก 0-1000 kg`;
      return { reps, weight_kg: weight };
    });
    return { exercise_id: exerciseId, sets };
  });
  throwIfInvalid(fields);
  return { name, notes: notes || null, log_date: body.log_date, plan_day_id: planDayId, exercises };
}

module.exports = { MUSCLE_GROUPS, parseExercise, parsePlan, parseSession };
