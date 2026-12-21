// Workout Planner: บันทึกการซ้อม แผน ท่า ประวัติ และสถิติ (ข้อความผู้ใช้ใส่ผ่าน textContent / value เท่านั้น)
import { api } from '../../api.js';
import { $, el, icon, icons, iconButton, num, shortDate, today, shiftDate, pageError, act, clearMessages, handleForm, latestOnly, debounce } from '../../ui.js';

const MUSCLES = { chest: 'อก', back: 'หลัง', shoulders: 'ไหล่', arms: 'แขน', legs: 'ขา', core: 'หน้าท้อง', full_body: 'ทั้งตัว' };
const WEEKDAYS = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'];
const fullDate = (date) => new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', dateStyle: 'medium' }).format(new Date(`${date}T00:00:00Z`));

const TABS = ['log', 'plans', 'library', 'history'];
let tab = 'log';
let plans = [];
let draft = blankDraft(today());
let planDraft = null;

function blankDraft(date) {
  return { id: null, log_date: date, name: '', notes: '', plan_day_id: null, exercises: [] };
}
const blankSet = (previous) => ({ reps: previous?.reps ?? '', weight_kg: previous?.weight_kg ?? '' });

// ---------- ตัวจับเวลาพัก ----------
let restTimer = null;
let restEnd = 0;
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

function tickRest() {
  const left = Math.max(0, Math.ceil((restEnd - Date.now()) / 1000));
  $('#rest-left').textContent = clock(left);
  if (left === 0) {
    stopRest();
    navigator.vibrate?.(300);
    $('#rest-left').textContent = 'พักครบแล้ว';
    $('#rest-timer').hidden = false;
  }
}
function startRest(seconds) {
  clearInterval(restTimer);
  restEnd = Date.now() + seconds * 1000;
  $('#rest-timer').hidden = false;
  restTimer = setInterval(tickRest, 250);
  tickRest();
}
function stopRest() {
  clearInterval(restTimer);
  restTimer = null;
  $('#rest-timer').hidden = true;
}
$('#rest-add').addEventListener('click', () => startRest(Math.max(0, Math.ceil((restEnd - Date.now()) / 1000)) + 30));
$('#rest-stop').addEventListener('click', stopRest);

// ---------- เลือกท่า ----------
const picker = $('#picker-dialog');
let pickResolve = null;
const muscleOptions = (all) => [all && el('option', { value: '' }, 'ทุกกลุ่ม'), ...Object.entries(MUSCLES).map(([value, label]) => el('option', { value }, label))];
$('#picker-muscle').replaceChildren(...muscleOptions(true).filter(Boolean));
$('#exercise-form').elements.muscle_group.replaceChildren(...muscleOptions(false).filter(Boolean));

const searchPicker = latestOnly(
  (q, muscle) => api('GET', `/exercises?q=${encodeURIComponent(q)}&muscle=${muscle}`).catch((error) => ({ exercises: [], error })),
  ({ exercises, error }) => {
    $('#picker-results').replaceChildren(...(exercises.length
      ? exercises.map((exercise) => el('li', {}, el('button', { type: 'button', onclick: () => finishPick(exercise) },
        el('span', {}, exercise.name),
        el('small', { class: 'muted' }, [MUSCLES[exercise.muscle_group], exercise.equipment].filter(Boolean).join(' · ')))))
      : [el('li', { class: 'muted pad' }, error ? error.message : 'ไม่พบท่า เพิ่มท่าใหม่ได้ที่แท็บ "ท่าออกกำลังกาย"')]));
  },
);
const refreshPicker = () => searchPicker($('#picker-query').value.trim(), $('#picker-muscle').value);

function finishPick(exercise) {
  const resolve = pickResolve;
  pickResolve = null;
  picker.close();
  resolve?.(exercise);
}
picker.addEventListener('close', () => { pickResolve?.(null); pickResolve = null; });
$('#picker-query').addEventListener('input', debounce(refreshPicker));
$('#picker-muscle').addEventListener('change', refreshPicker);

function pickExercise() {
  $('#picker-query').value = '';
  $('#picker-muscle').value = '';
  refreshPicker();
  picker.showModal();
  return new Promise((resolve) => { pickResolve = resolve; });
}

// ---------- แท็บ: บันทึกการซ้อม ----------
const field = (type, value, onInput, attrs = {}) => {
  const input = el('input', { type, value: value ?? '', ...attrs });
  input.addEventListener('input', () => onInput(input.value));
  return input;
};

function applyDay(dayId) {
  if (!dayId) { draft.plan_day_id = null; return; }
  const day = plans.flatMap((plan) => plan.days).find((item) => item.id === Number(dayId));
  if (!day) return;
  const hasSets = draft.exercises.some((item) => item.sets.some((set) => set.reps !== '' || set.weight_kg !== ''));
  if (hasSets && !window.confirm('แทนที่ท่าที่กรอกไว้ด้วยแผนนี้?')) return;
  draft.plan_day_id = day.id;
  draft.name = day.name;
  draft.exercises = day.exercises.map((item) => ({
    exercise_id: item.exercise_id,
    name: item.name,
    rest: item.rest_seconds,
    target: `${item.target_sets} × ${item.target_reps}`,
    sets: Array.from({ length: item.target_sets }, () => blankSet({ reps: /^\d+/.exec(item.target_reps)?.[0] ?? '' })),
  }));
}

function exerciseBlock(item, index) {
  const sets = item.sets.map((set, setIndex) => el('div', { class: 'set-row' },
    el('span', { class: 'muted set-no' }, String(setIndex + 1)),
    field('number', set.weight_kg, (v) => { set.weight_kg = v; }, { inputmode: 'decimal', step: 'any', min: 0, placeholder: 'kg', 'aria-label': `น้ำหนักเซ็ต ${setIndex + 1}` }),
    field('number', set.reps, (v) => { set.reps = v; }, { inputmode: 'numeric', step: 1, min: 1, placeholder: 'ครั้ง', 'aria-label': `จำนวนครั้งเซ็ต ${setIndex + 1}` }),
    iconButton('timer', 'เริ่มจับเวลาพัก', () => startRest(item.rest ?? 90)),
    iconButton('x', `ลบเซ็ต ${setIndex + 1}`, () => { item.sets.splice(setIndex, 1); renderLog(); })));
  return el('article', { class: 'card ex-block' },
    el('div', { class: 'meal-head' },
      el('h2', { class: 'grow' }, item.name, item.target ? el('small', { class: 'muted block' }, `เป้า ${item.target} · พัก ${item.rest} วิ`) : null),
      iconButton('trash-2', `เอา ${item.name} ออก`, () => { draft.exercises.splice(index, 1); renderLog(); })),
    ...sets,
    el('button', { type: 'button', onclick: () => { item.sets.push(blankSet(item.sets.at(-1))); renderLog(); } }, icon('plus'), 'เพิ่มเซ็ต'));
}

function renderLog() {
  const days = plans.flatMap((plan) => plan.days.map((day) => ({ plan, day })));
  const daySelect = el('select', { 'aria-label': 'เริ่มจากแผน' },
    el('option', { value: '' }, 'ไม่ใช้แผน (เลือกท่าเอง)'),
    ...plans.map((plan) => el('optgroup', { label: plan.name },
      ...plan.days.map((day) => el('option', { value: day.id }, day.name)))));
  daySelect.value = draft.plan_day_id ?? '';
  daySelect.addEventListener('change', () => { applyDay(daySelect.value); renderLog(); });

  const nameInput = field('text', draft.name, (v) => { draft.name = v; }, { maxlength: 100, placeholder: 'ชื่อการซ้อม เช่น Push Day', 'aria-label': 'ชื่อการซ้อม' });
  const notes = field('text', draft.notes, (v) => { draft.notes = v; }, { maxlength: 500, placeholder: 'บันทึกเพิ่มเติม', 'aria-label': 'บันทึกเพิ่มเติม' });
  const message = el('p', { class: 'form-message', role: 'alert' });
  const save = el('button', { type: 'button', class: 'primary' }, draft.id ? 'บันทึกการแก้ไข' : 'บันทึกการซ้อม');

  save.addEventListener('click', async () => {
    message.textContent = '';
    message.classList.remove('success');
    save.disabled = true;
    try {
      const body = {
        name: draft.name, notes: draft.notes, log_date: draft.log_date, plan_day_id: draft.plan_day_id,
        exercises: draft.exercises.map((item) => ({
          exercise_id: item.exercise_id,
          sets: item.sets.map((set) => ({ reps: set.reps, weight_kg: set.weight_kg })),
        })),
      };
      await api(draft.id ? 'PUT' : 'POST', draft.id ? `/workouts/${draft.id}` : '/workouts', body);
      draft = blankDraft(today());
      stopRest();
      setTab('history');
    } catch (error) {
      message.textContent = error.fields?.exercises ?? error.fields?.name ?? error.fields?.log_date ?? error.message;
    } finally {
      save.disabled = false;
    }
  });

  $('#wtab-log').replaceChildren(
    el('article', { class: 'card stack' },
      el('h2', {}, draft.id ? `แก้ไขการซ้อมวันที่ ${fullDate(draft.log_date)}` : `ซ้อมวันที่ ${fullDate(draft.log_date)}`),
      days.length ? daySelect : el('p', { class: 'muted note' }, 'ยังไม่มีแผน สร้างได้ที่แท็บ "แผนซ้อม" หรือเลือกท่าเองด้านล่าง'),
      nameInput),
    ...draft.exercises.map(exerciseBlock),
    el('button', { type: 'button', onclick: async () => {
      const exercise = await pickExercise();
      if (!exercise) return;
      draft.exercises.push({ exercise_id: exercise.id, name: exercise.name, rest: 90, sets: [blankSet()] });
      renderLog();
    } }, icon('plus'), 'เพิ่มท่า'),
    el('article', { class: 'card stack' }, notes, message, save,
      draft.id ? el('button', { type: 'button', onclick: () => { draft = blankDraft(selectedDay()); renderLog(); } }, 'ยกเลิกการแก้ไข') : null,
      el('p', { class: 'muted note' }, 'น้ำหนักเว้นว่างได้ถ้าเป็นท่าที่ใช้น้ำหนักตัว ระบบไม่คำนวณแคลอรี่จากการออกกำลังกาย')));
  icons();
}

let currentDate = today();
const selectedDay = () => currentDate;

// ---------- แท็บ: แผนซ้อม ----------
function planCard(plan) {
  return el('article', { class: 'card' },
    el('div', { class: 'meal-head' },
      el('h2', { class: 'grow' }, plan.name),
      iconButton('pencil', `แก้ไขแผน ${plan.name}`, () => { planDraft = structuredClone(plan); renderPlans(); }),
      iconButton('trash-2', `ลบแผน ${plan.name}`, () => act(async () => {
        if (!window.confirm(`ลบแผน "${plan.name}" ? บันทึกการซ้อมที่เคยทำจะยังอยู่`)) return;
        await api('DELETE', `/workout-plans/${plan.id}`);
        await loadPlans();
        renderPlans();
      }))),
    el('ul', { class: 'list' }, plan.days.map((day) => el('li', {},
      el('span', { class: 'grow' },
        day.name, day.weekday ? el('span', { class: 'badge' }, WEEKDAYS[day.weekday - 1]) : null,
        el('small', { class: 'muted block' }, day.exercises.map((e) => `${e.name} ${e.target_sets}×${e.target_reps}`).join(' · ') || 'ยังไม่มีท่า')),
      el('button', { type: 'button', onclick: () => {
        draft = blankDraft(selectedDay());
        applyDay(day.id);
        setTab('log');
      } }, 'เริ่มซ้อม')))));
}

function planEditor() {
  const draftPlan = planDraft;
  const message = el('p', { class: 'form-message', role: 'alert' });

  const dayEditor = (day, dayIndex) => el('article', { class: 'card stack' },
    el('div', { class: 'meal-head' },
      el('div', { class: 'grow stack' },
        field('text', day.name, (v) => { day.name = v; }, { maxlength: 100, placeholder: `ชื่อวันที่ ${dayIndex + 1} เช่น Push`, 'aria-label': `ชื่อวันที่ ${dayIndex + 1}` }),
        (() => {
          const select = el('select', { 'aria-label': 'วันในสัปดาห์' }, el('option', { value: '' }, 'ไม่กำหนดวัน'),
            ...WEEKDAYS.map((label, i) => el('option', { value: i + 1 }, label)));
          select.value = day.weekday ?? '';
          select.addEventListener('change', () => { day.weekday = select.value || null; });
          return select;
        })()),
      iconButton('trash-2', `ลบวันที่ ${dayIndex + 1}`, () => { draftPlan.days.splice(dayIndex, 1); renderPlans(); })),
    ...day.exercises.map((item, index) => el('div', { class: 'plan-ex' },
      el('span', { class: 'grow' }, item.name),
      field('number', item.target_sets, (v) => { item.target_sets = v; }, { inputmode: 'numeric', min: 1, 'aria-label': `เซ็ต ${item.name}` }),
      el('span', { class: 'muted' }, '×'),
      field('text', item.target_reps, (v) => { item.target_reps = v; }, { maxlength: 7, 'aria-label': `ครั้ง ${item.name}` }),
      field('number', item.rest_seconds, (v) => { item.rest_seconds = v; }, { inputmode: 'numeric', min: 0, 'aria-label': `พัก (วินาที) ${item.name}` }),
      iconButton('x', `เอา ${item.name} ออก`, () => { day.exercises.splice(index, 1); renderPlans(); }))),
    day.exercises.length ? el('p', { class: 'muted note' }, 'แต่ละท่า: จำนวนเซ็ต × จำนวนครั้ง (เช่น 10 หรือ 8-12) และเวลาพัก (วินาที)') : null,
    el('button', { type: 'button', onclick: async () => {
      const exercise = await pickExercise();
      if (!exercise) return;
      day.exercises.push({ exercise_id: exercise.id, name: exercise.name, target_sets: 3, target_reps: '10', rest_seconds: 90 });
      renderPlans();
    } }, icon('plus'), 'เพิ่มท่า'));

  const save = el('button', { type: 'button', class: 'primary' }, 'บันทึกแผน');
  save.addEventListener('click', async () => {
    message.textContent = '';
    save.disabled = true;
    try {
      const body = {
        name: draftPlan.name,
        days: draftPlan.days.map((day) => ({
          name: day.name, weekday: day.weekday,
          exercises: day.exercises.map(({ exercise_id: id, target_sets: sets, target_reps: reps, rest_seconds: rest }) => ({ exercise_id: id, target_sets: sets, target_reps: reps, rest_seconds: rest })),
        })),
      };
      await api(draftPlan.id ? 'PUT' : 'POST', draftPlan.id ? `/workout-plans/${draftPlan.id}` : '/workout-plans', body);
      planDraft = null;
      await loadPlans();
      renderPlans();
    } catch (error) {
      message.textContent = error.fields?.name ?? error.fields?.days ?? error.fields?.exercises ?? error.message;
    } finally {
      save.disabled = false;
    }
  });

  return [
    el('article', { class: 'card stack' },
      el('h2', {}, draftPlan.id ? 'แก้ไขแผน' : 'สร้างแผนใหม่'),
      field('text', draftPlan.name, (v) => { draftPlan.name = v; }, { maxlength: 100, placeholder: 'ชื่อแผน เช่น Push/Pull/Legs', 'aria-label': 'ชื่อแผน' })),
    ...draftPlan.days.map(dayEditor),
    el('button', { type: 'button', onclick: () => { draftPlan.days.push({ name: '', weekday: null, exercises: [] }); renderPlans(); } }, icon('plus'), 'เพิ่มวัน'),
    el('article', { class: 'card stack' }, message, save, el('button', { type: 'button', onclick: () => { planDraft = null; renderPlans(); } }, 'ยกเลิก')),
  ];
}

function renderPlans() {
  $('#wtab-plans').replaceChildren(...(planDraft ? planEditor() : [
    el('button', { type: 'button', class: 'primary', onclick: () => { planDraft = { id: null, name: '', days: [{ name: '', weekday: null, exercises: [] }] }; renderPlans(); } }, icon('plus'), 'สร้างแผนใหม่'),
    ...(plans.length ? plans.map(planCard) : [el('p', { class: 'muted' }, 'ยังไม่มีแผน')]),
  ]));
  icons();
}

async function loadPlans() {
  plans = (await api('GET', '/workout-plans')).plans;
}

// ---------- แท็บ: ท่าออกกำลังกาย ----------
const exerciseDialog = $('#exercise-dialog');
const exerciseForm = $('#exercise-form');
let editingExercise = null;
let libraryFilters = { q: '', muscle: '', filter: '' };

function openExercise(exercise) {
  editingExercise = exercise ?? null;
  exerciseForm.reset();
  clearMessages(exerciseForm);
  $('#exercise-title').textContent = exercise ? 'แก้ไขท่า' : 'เพิ่มท่า';
  if (exercise) {
    exerciseForm.elements.name.value = exercise.name;
    exerciseForm.elements.muscle_group.value = exercise.muscle_group;
    exerciseForm.elements.equipment.value = exercise.equipment ?? '';
  }
  exerciseDialog.showModal();
}
handleForm(exerciseForm, async (data) => {
  await api(editingExercise ? 'PUT' : 'POST', editingExercise ? `/exercises/${editingExercise.id}` : '/exercises', data);
  exerciseDialog.close();
  await renderLibrary();
});

const loadLibrary = latestOnly(
  ({ q, muscle, filter }) => api('GET', `/exercises?q=${encodeURIComponent(q)}&muscle=${muscle}&filter=${filter}`),
  ({ exercises }) => {
    $('#library-list').replaceChildren(...(exercises.length ? exercises.map((exercise) => el('li', {},
      el('span', { class: 'grow' }, exercise.name,
        el('small', { class: 'muted block' }, [MUSCLES[exercise.muscle_group], exercise.equipment].filter(Boolean).join(' · '))),
      exercise.is_own ? iconButton('pencil', `แก้ไข ${exercise.name}`, () => openExercise(exercise)) : null,
      exercise.is_own ? iconButton('trash-2', `ลบ ${exercise.name}`, () => act(async () => {
        if (!window.confirm(`ลบท่า "${exercise.name}" ? ประวัติที่เคยบันทึกจะยังอยู่`)) return;
        await api('DELETE', `/exercises/${exercise.id}`);
        await renderLibrary();
      })) : null)) : [el('li', { class: 'muted' }, 'ไม่พบท่า')]));
    icons();
  },
);
const renderLibrary = () => act(() => loadLibrary(libraryFilters));

function buildLibrary() {
  const search = el('input', { type: 'search', placeholder: 'ค้นหาท่า', 'aria-label': 'ค้นหาท่า', maxlength: 100 });
  search.addEventListener('input', debounce(() => { libraryFilters.q = search.value.trim(); renderLibrary(); }));
  const muscle = el('select', { 'aria-label': 'กลุ่มกล้ามเนื้อ' }, ...muscleOptions(true).filter(Boolean));
  muscle.addEventListener('change', () => { libraryFilters.muscle = muscle.value; renderLibrary(); });
  const filter = el('select', { 'aria-label': 'ตัวกรอง' }, el('option', { value: '' }, 'ทั้งหมด'), el('option', { value: 'mine' }, 'ท่าของฉัน'));
  filter.addEventListener('change', () => { libraryFilters.filter = filter.value; renderLibrary(); });
  $('#wtab-library').replaceChildren(
    el('div', { class: 'toolbar' }, search, muscle, filter,
      el('button', { type: 'button', class: 'primary', onclick: () => openExercise() }, icon('plus'), 'เพิ่มท่า')),
    el('ul', { id: 'library-list', class: 'card list' }));
  icons();
}

// ---------- แท็บ: ประวัติและสถิติ ----------
const cursor = { year: Number(today().slice(0, 4)), month: Number(today().slice(5, 7)) };
let pickedDay = null;
const pad = (n) => String(n).padStart(2, '0');

const monthLabel = () => new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(cursor.year, cursor.month - 1, 1)));

async function renderHistory() {
  const first = `${cursor.year}-${pad(cursor.month)}-01`;
  const lastDay = new Date(Date.UTC(cursor.year, cursor.month, 0)).getUTCDate();
  const last = `${cursor.year}-${pad(cursor.month)}-${pad(lastDay)}`;
  const to = last > today() ? today() : last;
  const [list, records] = await Promise.all([
    first > today() ? { workouts: [] } : api('GET', `/workouts?from=${first}&to=${to}`),
    api('GET', '/workouts/records'),
  ]);
  const byDate = new Map();
  for (const workout of list.workouts) byDate.set(workout.log_date, [...(byDate.get(workout.log_date) ?? []), workout]);

  const offset = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // เริ่มวันจันทร์
  const cells = [...Array(offset).fill(null), ...Array.from({ length: lastDay }, (_, i) => `${cursor.year}-${pad(cursor.month)}-${pad(i + 1)}`)];
  const grid = el('div', { class: 'calendar', role: 'grid', 'aria-label': monthLabel() },
    ...WEEKDAYS.map((name) => el('span', { class: 'cal-head muted', role: 'columnheader' }, name.slice(0, 2))),
    ...cells.map((date) => {
      if (!date) return el('span');
      const done = byDate.has(date);
      const button = el('button', {
        type: 'button', class: `cal-day${done ? ' done' : ''}`, 'aria-pressed': String(pickedDay === date),
        'aria-label': `${fullDate(date)}${done ? ' มีการซ้อม' : ''}`, disabled: date > today(),
        onclick: () => { pickedDay = pickedDay === date ? null : date; renderHistory(); },
      }, String(Number(date.slice(8))));
      return button;
    }));

  const shown = pickedDay ? list.workouts.filter((w) => w.log_date === pickedDay) : list.workouts;
  const row = (workout) => el('li', {},
    el('span', { class: 'grow' }, workout.name,
      el('small', { class: 'muted block' }, `${fullDate(workout.log_date)} · ${workout.exercises} ท่า · ${workout.sets} เซ็ต · วอลุ่ม ${num(workout.volume_kg)} kg`)),
    iconButton('pencil', `แก้ไข ${workout.name}`, () => act(async () => {
      const { workout: full } = await api('GET', `/workouts/${workout.id}`);
      draft = {
        id: full.id, log_date: full.log_date, name: full.name, notes: full.notes ?? '', plan_day_id: full.plan_day_id,
        exercises: full.exercises.map((item) => ({
          exercise_id: item.exercise_id, name: item.name, rest: 90,
          sets: item.sets.map((set) => ({ reps: set.reps, weight_kg: set.weight_kg ?? '' })),
        })),
      };
      setTab('log');
    })),
    iconButton('trash-2', `ลบ ${workout.name}`, () => act(async () => {
      if (!window.confirm(`ลบการซ้อม "${workout.name}" วันที่ ${fullDate(workout.log_date)} ?`)) return;
      await api('DELETE', `/workouts/${workout.id}`);
      await renderHistory();
    })));

  const prev = () => { cursor.month -= 1; if (cursor.month < 1) { cursor.month = 12; cursor.year -= 1; } pickedDay = null; act(renderHistory); };
  const next = () => { cursor.month += 1; if (cursor.month > 12) { cursor.month = 1; cursor.year += 1; } pickedDay = null; act(renderHistory); };
  const isCurrentMonth = cursor.year === Number(today().slice(0, 4)) && cursor.month === Number(today().slice(5, 7));
  const nextButton = iconButton('chevron-right', 'เดือนถัดไป', next);
  nextButton.disabled = isCurrentMonth;

  $('#wtab-history').replaceChildren(
    el('div', { class: 'settings' },
      el('article', { class: 'card' },
        el('div', { class: 'meal-head' }, iconButton('chevron-left', 'เดือนก่อนหน้า', prev), el('h2', { class: 'grow cal-title' }, monthLabel()), nextButton),
        grid,
        el('p', { class: 'muted note' }, `ซ้อม ${byDate.size} วันในเดือนนี้`)),
      el('article', { class: 'card' },
        el('h2', {}, 'สถิติส่วนตัว (PR)'),
        records.records.length
          ? el('div', { class: 'table-wrap scroll' }, el('table', {},
            el('thead', {}, el('tr', {}, ...['ท่า', 'หนักสุด', 'ครั้ง', '1RM*'].map((t) => el('th', {}, t)))),
            el('tbody', {}, ...records.records.map((r) => el('tr', {},
              el('td', {}, r.name), el('td', {}, `${num(r.max_weight_kg)} kg`), el('td', {}, String(r.reps)), el('td', {}, `${num(r.estimated_1rm_kg)} kg`))))))
          : el('p', { class: 'muted' }, 'ยังไม่มีข้อมูลน้ำหนัก บันทึกการซ้อมที่มีน้ำหนักเพื่อดู PR'),
        el('p', { class: 'muted note' }, '*1RM คำนวณจากสูตร Epley เป็นค่าประมาณ ไม่ควรใช้แทนการทดสอบจริง'))),
    el('article', { class: 'card history' },
      el('h2', {}, pickedDay ? `การซ้อมวันที่ ${fullDate(pickedDay)}` : 'การซ้อมในเดือนนี้'),
      el('ul', { class: 'list' }, shown.length ? shown.map(row) : [el('li', { class: 'muted' }, 'ยังไม่มีการซ้อม')])));
  icons();
}

// ---------- ควบคุมแท็บ ----------
function setTab(next) {
  tab = next;
  pageError();
  document.querySelectorAll('[data-wtab]').forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.wtab === tab)));
  for (const name of TABS) $(`#wtab-${name}`).hidden = name !== tab;
  if (tab === 'log') act(async () => { await loadPlans(); renderLog(); });
  if (tab === 'plans') act(async () => { await loadPlans(); renderPlans(); });
  if (tab === 'library') { if (!$('#library-list')) buildLibrary(); renderLibrary(); }
  if (tab === 'history') act(renderHistory);
}

document.querySelectorAll('[data-wtab]').forEach((button) => button.addEventListener('click', () => setTab(button.dataset.wtab)));
for (const node of document.querySelectorAll('#picker-dialog [data-close], #exercise-dialog [data-close]')) {
  node.addEventListener('click', () => node.closest('dialog').close());
}

export function showWorkout(date) {
  currentDate = date;
  if (!draft.id) draft.log_date = date;
  setTab(tab);
}
