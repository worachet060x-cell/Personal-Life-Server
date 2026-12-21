import { api } from '../../api.js';
import { $, MEALS, el, icon, icons, num, shortDate, latestOnly, pageError } from '../../ui.js';

function bar(label, eaten, target, unit) {
  const percent = target ? Math.round((eaten / target) * 100) : 0;
  const fill = el('span');
  fill.style.width = `${Math.min(percent, 100)}%`;
  return el(
    'div',
    { class: `meter${percent > 100 ? ' over' : ''}` },
    el('div', { class: 'meter-label' },
      el('span', {}, label),
      el('span', { class: 'muted' }, target ? `${num(eaten)} / ${num(target)} ${unit}` : `${num(eaten)} ${unit}`)),
    el('div', { class: 'track', role: 'progressbar', 'aria-label': label, 'aria-valuenow': percent, 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill),
  );
}

function calorieCard({ goal, totals }) {
  const eaten = totals.calories_kcal;
  if (!goal?.calories_kcal) {
    return el('article', { class: 'card hero' },
      el('h2', {}, 'พลังงาน'),
      el('p', { class: 'big' }, num(eaten), el('small', {}, ' kcal ที่กินแล้ว')),
      el('p', { class: 'muted' }, 'ยังไม่มีเป้าหมายสำหรับวันนี้ที่เลือก'),
      el('a', { class: 'button primary', href: '#goals' }, 'ตั้งเป้าหมาย'));
  }
  const remaining = goal.calories_kcal - eaten;
  const percent = Math.round((eaten / goal.calories_kcal) * 100);
  const ring = el('div', { class: `ring${percent > 100 ? ' over' : ''}` }, el('div', {}, el('strong', {}, `${percent}%`)));
  ring.style.setProperty('--percent', Math.min(percent, 100));
  const stat = (label, value) => el('div', {}, el('dt', {}, label), el('dd', {}, value));
  return el('article', { class: 'card hero' },
    el('h2', {}, 'พลังงาน'),
    el('div', { class: 'hero-body' },
      el('div', {},
        el('p', { class: 'big' }, num(Math.abs(remaining)), el('small', {}, remaining >= 0 ? ' kcal ที่เหลือ' : ' kcal เกินเป้า')),
        el('dl', { class: 'stats' }, stat('เป้าหมาย', num(goal.calories_kcal)), stat('กินแล้ว', num(eaten)))),
      ring));
}

function activity(item) {
  const [name, text] = {
    food: ['utensils', `${item.label} · ${num(item.value)} kcal`],
    water: ['droplet', `ดื่มน้ำ ${num(item.value)} ml`],
    weight: ['scale', `น้ำหนัก ${num(item.value)} kg`],
    workout: ['dumbbell', `ออกกำลังกาย ${item.label}`],
  }[item.type];
  return el('li', {}, icon(name), el('span', { class: 'grow' }, text), el('small', { class: 'muted' }, shortDate(item.date)));
}

function render(data) {
  if (!data) return;
  const { goal, totals, weight } = data;
  const difference = weight.current_kg !== null && weight.target_kg !== null ? weight.current_kg - weight.target_kg : null;

  $('#dashboard-page').replaceChildren(el('div', { class: 'grid' },
    calorieCard(data),
    el('article', { class: 'card' },
      el('h2', {}, 'สารอาหาร'),
      bar('โปรตีน', totals.protein_g, goal?.protein_g, 'g'),
      bar('คาร์โบไฮเดรต', totals.carbs_g, goal?.carbs_g, 'g'),
      bar('ไขมัน', totals.fat_g, goal?.fat_g, 'g')),
    el('article', { class: 'card' },
      el('h2', {}, 'น้ำดื่ม'),
      bar('วันนี้ที่เลือก', data.water_ml, goal?.water_ml, 'ml'),
      el('a', { class: 'text-link', href: '#water' }, 'บันทึกน้ำ')),
    el('article', { class: 'card' },
      el('h2', {}, 'น้ำหนัก'),
      weight.current_kg === null
        ? el('p', { class: 'muted' }, 'ยังไม่มีข้อมูลน้ำหนัก')
        : el('p', { class: 'big' }, num(weight.current_kg), el('small', {}, ` kg (${shortDate(weight.measured_on)})`)),
      el('p', { class: 'muted' }, weight.target_kg === null ? 'ยังไม่ได้ตั้งน้ำหนักเป้าหมาย' : `เป้าหมาย ${num(weight.target_kg)} kg`),
      difference === null ? null : el('p', {}, difference === 0 ? 'ถึงเป้าหมายแล้ว' : `ห่างจากเป้า ${num(Math.abs(difference))} kg`),
      el('a', { class: 'text-link', href: '#body' }, 'บันทึกน้ำหนัก')),
    el('article', { class: 'card' },
      el('h2', {}, 'อาหารในวันนี้ที่เลือก'),
      el('ul', { class: 'list' }, data.meals.map((meal) => el('li', {},
        el('span', { class: 'grow' }, MEALS[meal.type], el('small', { class: 'muted block' }, meal.items.join(', ') || 'ยังไม่มีรายการ')),
        el('span', {}, `${num(meal.calories_kcal)} kcal`)))),
      el('a', { class: 'text-link', href: '#food-diary' }, 'ไปที่ Food Diary')),
    el('article', { class: 'card' },
      el('h2', {}, 'ออกกำลังกาย'),
      data.workouts.length
        ? el('ul', { class: 'list' }, data.workouts.map((w) => el('li', {}, icon('dumbbell'), el('span', { class: 'grow' }, w.name), el('span', { class: 'muted' }, `${w.sets} เซ็ต`))))
        : el('p', { class: 'muted' }, 'ยังไม่มีการซ้อมในวันนี้'),
      el('a', { class: 'text-link', href: '#workout' }, 'ไปที่ Workout Planner')),
    el('article', { class: 'card' },
      el('h2', {}, 'กิจกรรมล่าสุด'),
      data.recent.length
        ? el('ul', { class: 'list' }, data.recent.map(activity))
        : el('p', { class: 'muted' }, 'ยังไม่มีกิจกรรม'))));
  icons();
}

const load = latestOnly(async (date) => {
  pageError();
  try {
    return await api('GET', `/dashboard?date=${date}`);
  } catch (error) {
    pageError(error);
    $('#dashboard-page').replaceChildren();
    return null;
  }
}, render);

export function showDashboard(date) {
  $('#dashboard-page').replaceChildren(el('p', { class: 'muted' }, 'กำลังโหลด…'));
  return load(date);
}
