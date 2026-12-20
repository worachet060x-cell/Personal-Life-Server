// โครงหน้า: login, เมนู, เลือกหน้า/วันที่ และ Settings
import { api } from './api.js';
import { $, icons, today, shiftDate, pageError, handleForm, showSuccess } from './ui.js';
import { showDashboard } from './pages/dashboard.js';
import { showDiary } from './pages/diary.js';
import { showFoods } from './pages/foods.js';
import { showGoals } from './pages/goals.js';
import { showWater } from './pages/water.js';
import { showBody } from './pages/body.js';
import { showAnalytics } from './pages/analytics.js';
import { showMembers } from './pages/members.js';
import { showWorkout } from './pages/workout.js';
import { showFinance } from './pages/finance.js';
import { showTransactions } from './pages/finance-tx.js';
import { showDebts } from './pages/finance-debts.js';

// [ชื่อหน้า, section ที่แสดง, ฟังก์ชันโหลดข้อมูล, ข้อความเมื่อยังไม่เปิดใช้]
const PAGES = {
  dashboard: ['Dashboard', 'dashboard-page', () => showDashboard(selectedDate)],
  nutrition: ['Nutrition', 'foods-page', showFoods],
  'food-diary': ['Food Diary', 'diary-page', () => showDiary(selectedDate, setDate)],
  goals: ['Nutrition Goals', 'goals-page', showGoals],
  water: ['Water Tracker', 'water-page', () => showWater(selectedDate)],
  body: ['Body Tracking', 'body-page', showBody],
  analytics: ['Analytics', 'analytics-page', () => showAnalytics(openDay)],
  workout: ['Workout Planner', 'workout-page', () => showWorkout(selectedDate)],
  finance: ['ภาพรวมการเงิน', 'finance-page', () => showFinance(selectedDate)],
  'finance-transactions': ['รายรับ-รายจ่าย', 'finance-transactions-page', showTransactions],
  'finance-debts': ['หนี้สิน', 'finance-debts-page', showDebts],
  settings: ['Settings', 'settings-page'],
  members: ['Members', 'members-page', () => showMembers(user.id)],
};
const DATED = new Set(['dashboard', 'food-diary', 'water', 'workout', 'finance']);

let user;
let selectedDate = today();
let knownToday = selectedDate;

// ---------- หน้า ----------
function setMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('#backdrop').hidden = !open;
  $('#menu-button').setAttribute('aria-expanded', String(open));
}

const currentPage = () => {
  if (user.must_change_password) return 'settings';
  const key = window.location.hash.slice(1);
  // หน้า Members แสดงเฉพาะผู้ดูแล (สิทธิ์จริงตรวจที่ API)
  if (key === 'members' && user.role !== 'admin') return 'dashboard';
  return Object.hasOwn(PAGES, key) ? key : 'dashboard';
};

function showDateBar() {
  $('#date-input').value = selectedDate;
  $('#date-input').max = today();
  $('#date-next').disabled = selectedDate >= today();
}

function setDate(date) {
  if (!date || date > today() || date < '2000-01-01') {
    showDateBar();
    return;
  }
  selectedDate = date;
  route();
}

window.addEventListener('open-day', (event) => openDay(event.detail));

/** จากตารางประวัติ: เปิด Food Diary ของวันนั้น */
function openDay(date) {
  selectedDate = date;
  window.location.hash = 'food-diary';
}

function route() {
  const key = currentPage();
  const [title, section, load, note] = PAGES[key];
  $('#page-title').textContent = title;
  document.querySelectorAll('.content > section').forEach((node) => { node.hidden = node.id !== section; });
  $('#placeholder-text').textContent = note || '';
  $('#date-bar').hidden = !DATED.has(key);
  showDateBar();
  pageError();
  document.querySelectorAll('nav a').forEach((link) => {
    if (link.getAttribute('href') === `#${key}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  setMenu(false);
  load?.();
}

function showName(fullName) {
  const name = fullName || user.username;
  $('#display-name').textContent = name;
  $('#user-email').textContent = user.email;
  // ข้ามสระหน้าของไทย (เ แ โ ใ ไ) เพื่อให้ได้พยัญชนะตัวแรก
  $('#avatar').textContent = [...name.replace(/^[เ-ไ]+/, '') || name][0].toUpperCase();
}

function fillProfile(profile) {
  const form = $('#profile-form');
  for (const [name, value] of Object.entries(profile)) {
    if (form.elements[name]) form.elements[name].value = value ?? '';
  }
  showName(profile.full_name);
}

async function showApp(currentUser) {
  user = currentUser;
  showName();
  $('#password-notice').hidden = !user.must_change_password;
  if (user.must_change_password) window.location.hash = 'settings';
  $('#members-link').hidden = user.role !== 'admin';
  $('#auth-view').hidden = true;
  $('#app-view').hidden = false;
  window.addEventListener('hashchange', route);
  route();

  const form = $('#profile-form');
  const button = form.querySelector('[type="submit"]');
  button.disabled = true; // ห้ามบันทึกก่อนโหลดค่าเดิมเสร็จ ไม่งั้นช่องว่างจะลบข้อมูล
  try {
    fillProfile((await api('GET', '/profile')).profile);
    button.disabled = false;
  } catch (error) {
    form.querySelector('.form-message').textContent = `โหลดโปรไฟล์ไม่สำเร็จ: ${error.message} (ลองรีเฟรชหน้า)`;
  }
}

async function showAuth() {
  const { registrationOpen } = await api('GET', '/auth/csrf');
  $('#to-register').hidden = !registrationOpen;
  $('#auth-view').hidden = false;
}

// ---------- เหตุการณ์ ----------
handleForm($('#login-form'), async (data) => {
  const result = await api('POST', '/auth/login', data);
  $('#login-form').reset();
  await showApp(result.user);
});

handleForm($('#register-form'), async (data) => {
  const result = await api('POST', '/auth/register', data);
  $('#register-form').reset();
  await showApp(result.user);
});

handleForm($('#profile-form'), async (data) => {
  fillProfile((await api('PUT', '/profile', data)).profile);
  showSuccess($('#profile-form'), 'บันทึกแล้ว');
});

handleForm($('#password-form'), async (data) => {
  await api('PUT', '/auth/password', data);
  $('#password-form').reset();
  if (user.must_change_password) {
    user.must_change_password = false;
    $('#password-notice').hidden = true;
    route();
    fillProfile((await api('GET', '/profile')).profile);
  }
  showSuccess($('#password-form'), 'เปลี่ยนรหัสผ่านแล้ว');
});

document.querySelectorAll('[data-show]').forEach((button) => {
  button.addEventListener('click', () => {
    for (const id of ['login-form', 'register-form']) $(`#${id}`).hidden = id !== button.dataset.show;
  });
});

$('#date-prev').addEventListener('click', () => setDate(shiftDate(selectedDate, -1)));
$('#date-next').addEventListener('click', () => setDate(shiftDate(selectedDate, 1)));
$('#date-today').addEventListener('click', () => setDate(today()));
$('#date-input').addEventListener('change', (event) => setDate(event.target.value));

$('#menu-button').addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
$('#backdrop').addEventListener('click', () => setMenu(false));
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setMenu(false); });

$('#logout-button').addEventListener('click', async () => {
  try {
    await api('POST', '/auth/logout');
  } catch (error) {
    if (error.status !== 401) {
      window.alert(`ออกจากระบบไม่สำเร็จ: ${error.message}`);
      return;
    }
  }
  window.location.replace('/'); // โหลดใหม่ทั้งหน้า ไม่ให้ข้อมูลของคนก่อนค้างอยู่
});

// เปิดแอปค้างข้ามวัน (เช่น บนมือถือ): ถ้าดูวันนี้อยู่ ให้เลื่อนไปวันใหม่ ไม่ให้บันทึกลงเมื่อวาน
function followToday() {
  const now = today();
  if (document.visibilityState !== 'visible' || now === knownToday) return;
  const wasToday = selectedDate === knownToday;
  knownToday = now;
  if (wasToday) selectedDate = now;
  if (user) route();
}
document.addEventListener('visibilitychange', followToday);
window.addEventListener('focus', followToday);

// ---------- เริ่มต้น ----------
async function start() {
  icons();
  try {
    await showApp((await api('GET', '/auth/me')).user);
  } catch (error) {
    if (error.status !== 401) throw error;
    await showAuth();
  }
  $('#loading').hidden = true;
}

start().catch((error) => { $('#loading').textContent = `เปิดแอปไม่สำเร็จ: ${error.message}`; });
