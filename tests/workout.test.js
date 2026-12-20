// ทดสอบ Workout Planner: ท่า แผน บันทึกการซ้อม สถิติ และการแยกข้อมูลระหว่างบัญชี
const test = require('node:test');
const assert = require('node:assert/strict');
const { startApp } = require('./helpers');
const { bangkokDate, addDays } = require('../src/utils/date');

let ctx;
let alice;
let bob;
let bench;
let squat;

test.before(async () => {
  ctx = await startApp();
  alice = await ctx.account('wk_alice');
  bob = await ctx.account('wk_bob');
  const { body } = await alice.client.request('GET', '/exercises?q=Bench');
  bench = body.exercises.find((e) => e.name.includes('Bench Press'));
  squat = (await alice.client.request('GET', '/exercises?q=Squat')).body.exercises.find((e) => e.name.includes('(Squat)'));
});
test.after(async () => {
  await ctx.pool.execute('DELETE FROM exercises WHERE user_id IS NOT NULL AND name LIKE ?', ['%_wk_test']);
  await ctx.stop();
});

const set = (reps, weight_kg) => ({ reps, weight_kg });
const session = (extra = {}) => ({
  name: 'Push Day', log_date: bangkokDate(), exercises: [{ exercise_id: bench.id, sets: [set(8, 60), set(6, 70)] }], ...extra,
});

test('มีท่ากลางให้ค้นหาและกรองกลุ่มกล้ามเนื้อได้', async () => {
  assert.ok(bench && squat);
  const legs = (await alice.client.request('GET', '/exercises?muscle=legs')).body.exercises;
  assert.ok(legs.length >= 5 && legs.every((e) => e.muscle_group === 'legs'));
  assert.equal((await alice.client.request('GET', '/exercises?muscle=bogus')).status, 400);
  assert.equal((await alice.client.request('GET', '/exercises?q=%25')).body.exercises.length, 0);
});

test('ท่าของใครของมัน: อีกคนไม่เห็น ใช้ไม่ได้ แก้/ลบไม่ได้', async () => {
  const mine = await alice.client.request('POST', '/exercises', { name: 'ท่าลับ_wk_test', muscle_group: 'core', equipment: 'ยาง' });
  assert.equal(mine.status, 201);
  const id = mine.body.exercise.id;

  assert.equal((await bob.client.request('GET', '/exercises?q=ท่าลับ')).body.exercises.length, 0);
  assert.equal((await bob.client.request('PUT', `/exercises/${id}`, { name: 'x', muscle_group: 'core' })).status, 404);
  assert.equal((await bob.client.request('DELETE', `/exercises/${id}`)).status, 404);
  const global = await alice.client.request('DELETE', `/exercises/${bench.id}`);
  assert.equal(global.status, 404);

  const useIt = { exercises: [{ exercise_id: id, sets: [set(10, null)] }] };
  assert.equal((await bob.client.request('POST', '/workouts', session(useIt))).status, 400);
  assert.equal((await bob.client.request('POST', '/workout-plans', { name: 'p', days: [{ name: 'd', exercises: [{ exercise_id: id, target_sets: 3, target_reps: '10' }] }] })).status, 400);

  const logged = await alice.client.request('POST', '/workouts', session(useIt));
  assert.equal(logged.status, 201);
  assert.equal((await alice.client.request('DELETE', `/exercises/${id}`)).status, 204);
  assert.equal((await alice.client.request('GET', `/workouts/${logged.body.workout.id}`)).body.workout.exercises[0].name, 'ท่าลับ_wk_test');
});

test('บันทึกการซ้อม: สรุปวอลุ่ม แก้ไข และลบ', async () => {
  const created = await alice.client.request('POST', '/workouts', session({ notes: 'ดี' }));
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const { id } = created.body.workout;
  assert.deepEqual(created.body.workout.exercises[0].sets, [set(8, 60), set(6, 70)]);

  const list = (await alice.client.request('GET', `/workouts?from=${addDays(bangkokDate(), -7)}`)).body.workouts.find((w) => w.id === id);
  assert.equal(list.sets, 2);
  assert.equal(list.volume_kg, 8 * 60 + 6 * 70);

  const edited = await alice.client.request('PUT', `/workouts/${id}`, session({
    name: 'Legs', exercises: [{ exercise_id: squat.id, sets: [set(5, 100), set(5, null)] }],
  }));
  assert.equal(edited.status, 200);
  assert.equal(edited.body.workout.name, 'Legs');
  assert.equal(edited.body.workout.exercises.length, 1);
  assert.equal(edited.body.workout.exercises[0].sets[1].weight_kg, null);

  assert.equal((await alice.client.request('DELETE', `/workouts/${id}`)).status, 204);
  assert.equal((await alice.client.request('GET', `/workouts/${id}`)).status, 404);
});

test('บันทึกการซ้อมของอีกบัญชีอ่าน/แก้/ลบไม่ได้ และไม่โผล่ในรายการหรือสถิติ', async () => {
  const mine = (await alice.client.request('POST', '/workouts', session({ name: 'ของ alice' }))).body.workout.id;
  assert.equal((await bob.client.request('GET', `/workouts/${mine}`)).status, 404);
  assert.equal((await bob.client.request('PUT', `/workouts/${mine}`, session({ name: 'ยึด' }))).status, 404);
  assert.equal((await bob.client.request('DELETE', `/workouts/${mine}`)).status, 404);
  assert.equal((await alice.client.request('GET', `/workouts/${mine}`)).body.workout.name, 'ของ alice');

  assert.deepEqual((await bob.client.request('GET', '/workouts')).body.workouts, []);
  assert.deepEqual((await bob.client.request('GET', '/workouts/records')).body.records, []);
  assert.ok((await alice.client.request('GET', '/workouts/records')).body.records.length >= 1);
});

test('ตรวจข้อมูลผิด: วันอนาคต ครั้ง/น้ำหนักผิด ไม่มีท่า', async () => {
  const bad = [
    session({ log_date: addDays(bangkokDate(), 1) }),
    session({ exercises: [] }),
    session({ exercises: [{ exercise_id: bench.id, sets: [set(0, 10)] }] }),
    session({ exercises: [{ exercise_id: bench.id, sets: [set(5, -1)] }] }),
    session({ exercises: [{ exercise_id: bench.id, sets: [set('', 10)] }] }),
    session({ exercises: [{ exercise_id: 999999999, sets: [set(5, 10)] }] }),
    session({ name: ' ' }),
    session({ plan_day_id: 999999999 }),
  ];
  for (const body of bad) assert.equal((await alice.client.request('POST', '/workouts', body)).status, 400, JSON.stringify(body).slice(0, 80));
});

test('แผนซ้อม: สร้าง แก้ เริ่มจากแผน ลบแล้วประวัติยังอยู่ และอีกบัญชีแตะไม่ได้', async () => {
  const plan = {
    name: 'PPL',
    days: [
      { name: 'Push', weekday: 1, exercises: [{ exercise_id: bench.id, target_sets: 4, target_reps: '8-12', rest_seconds: 120 }] },
      { name: 'Legs', weekday: null, exercises: [{ exercise_id: squat.id, target_sets: 5, target_reps: '5', rest_seconds: 180 }] },
    ],
  };
  const created = await alice.client.request('POST', '/workout-plans', plan);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const saved = created.body.plan;
  assert.equal(saved.days.length, 2);
  assert.equal(saved.days[0].exercises[0].target_reps, '8-12');

  for (const [method, path, body] of [['PUT', `/workout-plans/${saved.id}`, plan], ['DELETE', `/workout-plans/${saved.id}`]]) {
    assert.equal((await bob.client.request(method, path, body)).status, 404, method);
  }
  assert.deepEqual((await bob.client.request('GET', '/workout-plans')).body.plans, []);
  // bob ใช้วันของแผน alice ผูกกับบันทึกของตัวเองไม่ได้
  assert.equal((await bob.client.request('POST', '/workouts', session({ plan_day_id: saved.days[0].id }))).status, 400);

  const run = await alice.client.request('POST', '/workouts', session({ plan_day_id: saved.days[0].id }));
  assert.equal(run.status, 201);
  const updated = await alice.client.request('PUT', `/workout-plans/${saved.id}`, { ...plan, name: 'PPL v2', days: [plan.days[0]] });
  assert.equal(updated.body.plan.name, 'PPL v2');
  assert.equal(updated.body.plan.days.length, 1);

  assert.equal((await alice.client.request('DELETE', `/workout-plans/${saved.id}`)).status, 204);
  const after = await alice.client.request('GET', `/workouts/${run.body.workout.id}`);
  assert.equal(after.status, 200);
  assert.equal(after.body.workout.plan_day_id, null);

  const badPlans = [{ name: '', days: [] }, { name: 'x', days: [{ name: 'd', exercises: [{ exercise_id: bench.id, target_sets: 0, target_reps: '10' }] }] },
    { name: 'x', days: [{ name: 'd', exercises: [{ exercise_id: bench.id, target_sets: 3, target_reps: 'abc' }] }] }];
  for (const body of badPlans) assert.equal((await alice.client.request('POST', '/workout-plans', body)).status, 400);
});

test('สถิติ PR: หนักสุด + 1RM Epley และไม่นับเซ็ตน้ำหนักตัว', async () => {
  const user = await ctx.account('wk_pr');
  await user.client.request('POST', '/workouts', session({ log_date: addDays(bangkokDate(), -3), exercises: [{ exercise_id: bench.id, sets: [set(5, 80), set(10, null)] }] }));
  await user.client.request('POST', '/workouts', session({ exercises: [{ exercise_id: bench.id, sets: [set(3, 90), set(8, 80)] }] }));
  const [record] = (await user.client.request('GET', '/workouts/records')).body.records;
  assert.equal(record.max_weight_kg, 90);
  assert.equal(record.reps, 3);
  assert.equal(record.estimated_1rm_kg, 101.33); // 80 กก. x 8 ครั้งให้ค่าสูงกว่า 90 x 3 (99)
});

test('การซ้อมไม่ถูกนำไปหักแคลอรี่ และขึ้นใน Dashboard ของวันนั้น', async () => {
  const user = await ctx.account('wk_dash');
  await user.client.request('POST', '/workouts', session({ name: 'วันนี้ซ้อม' }));
  const dashboard = (await user.client.request('GET', `/dashboard?date=${bangkokDate()}`)).body;
  assert.equal(dashboard.workouts[0].name, 'วันนี้ซ้อม');
  assert.equal(dashboard.workouts[0].sets, 2);
  assert.equal(dashboard.totals.calories_kcal, 0);
  assert.ok(dashboard.recent.some((r) => r.type === 'workout'));
  assert.deepEqual((await bob.client.request('GET', `/dashboard?date=${bangkokDate()}`)).body.workouts, []);
});

test('Workout Analytics: สรุปช่วง รายสัปดาห์ กลุ่มกล้ามเนื้อ และพัฒนาการรายท่า', async () => {
  const user = await ctx.account('wk_stats');
  const today = bangkokDate();
  const log = (daysAgo, exercises) => user.client.request('POST', '/workouts', session({ log_date: addDays(today, -daysAgo), exercises }));
  assert.equal((await log(20, [{ exercise_id: bench.id, sets: [set(10, 50), set(10, 50)] }])).status, 201);
  assert.equal((await log(10, [{ exercise_id: bench.id, sets: [set(5, 60)] }, { exercise_id: squat.id, sets: [set(5, 100), set(10, null)] }])).status, 201);
  assert.equal((await log(2, [{ exercise_id: bench.id, sets: [set(5, 70)] }])).status, 201);

  const all = (await user.client.request('GET', `/analytics/workouts?from=${addDays(today, -29)}&to=${today}`)).body;
  assert.equal(all.sessions, 3);
  assert.equal(all.days_trained, 3);
  assert.equal(all.sets, 6);
  assert.equal(all.reps, 10 + 10 + 5 + 5 + 10 + 5);
  assert.equal(all.volume_kg, 1000 + 300 + 500 + 350);
  assert.equal(all.weeks.reduce((sum, w) => sum + w.sessions, 0), 3);
  assert.equal(all.weeks.reduce((sum, w) => sum + w.volume_kg, 0), all.volume_kg);
  assert.ok(all.weeks[0].from >= addDays(today, -29) && all.weeks.at(-1).to === today);
  assert.deepEqual(all.muscle_groups.map((m) => m.muscle_group), ['chest', 'legs']);
  assert.equal(all.muscle_groups[0].sets, 4);
  assert.equal(all.exercises[0].name, bench.name);
  assert.equal(all.exercises[0].sessions, 3);
  assert.equal(all.exercises[0].max_weight_kg, 70);

  const week = (await user.client.request('GET', `/analytics/workouts?from=${addDays(today, -6)}&to=${today}`)).body;
  assert.equal(week.sessions, 1);

  const progress = (await user.client.request('GET', `/analytics/workouts/exercises/${bench.id}?from=${addDays(today, -29)}&to=${today}`)).body;
  assert.deepEqual(progress.points.map((p) => p.max_weight_kg), [50, 60, 70]);
  assert.equal(progress.points[2].estimated_1rm_kg, 81.67);
  assert.equal(progress.points[0].volume_kg, 1000);

  const bodyweight = (await user.client.request('GET', `/analytics/workouts/exercises/${squat.id}?from=${addDays(today, -29)}&to=${today}`)).body;
  assert.equal(bodyweight.points[0].sets, 2);
  assert.equal(bodyweight.points[0].max_weight_kg, 100);

  const none = (await user.client.request('GET', `/analytics/workouts?from=${addDays(today, -400)}&to=${today}`));
  assert.equal(none.status, 400);
});

test('Workout Analytics: ไม่ปนข้อมูลข้ามบัญชี และท่าของคนอื่นเปิดดูไม่ได้', async () => {
  const owner = await ctx.account('wk_stat_owner');
  const other = await ctx.account('wk_stat_other');
  const secret = (await owner.client.request('POST', '/exercises', { name: 'ท่าลับสถิติ_wk_test', muscle_group: 'arms' })).body.exercise;
  await owner.client.request('POST', '/workouts', session({ exercises: [{ exercise_id: secret.id, sets: [set(8, 20)] }, { exercise_id: bench.id, sets: [set(8, 40)] }] }));

  const range = `from=${addDays(bangkokDate(), -29)}&to=${bangkokDate()}`;
  const theirs = (await other.client.request('GET', `/analytics/workouts?${range}`)).body;
  assert.equal(theirs.sessions, 0);
  assert.deepEqual(theirs.exercises, []);
  assert.equal((await other.client.request('GET', `/analytics/workouts/exercises/${secret.id}?${range}`)).status, 404);
  assert.deepEqual((await other.client.request('GET', `/analytics/workouts/exercises/${bench.id}?${range}`)).body.points, []);
  assert.equal((await owner.client.request('GET', `/analytics/workouts/exercises/${secret.id}?${range}`)).body.points.length, 1);
  assert.equal((await owner.client.request('GET', `/analytics/workouts/exercises/abc?${range}`)).status, 404);
  assert.equal((await owner.client.request('GET', `/analytics/workouts?from=2026-02-30&to=${bangkokDate()}`)).status, 400);
});
