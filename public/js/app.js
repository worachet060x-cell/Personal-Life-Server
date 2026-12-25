// โครงหน้า: login, เมนู, เลือกหน้า/วันที่ และ Settings
import { api } from './api.js';
import { $, el, icons, today, shiftDate, pageError, handleForm, showSuccess } from './ui.js';
import { showMembers } from './system/members.js';
import fitness from './modules/fitness/index.js';
import finance from './modules/finance/index.js';
import running from './modules/running/index.js';

// เพิ่มแอปใหม่: สร้างโฟลเดอร์ modules/<ชื่อ>/ พร้อม index.js แล้วใส่ไว้ในรายการนี้
const MODULES = [fitness, finance, running];

const HOME = 'home';
// หน้าระบบที่ไม่ใช่ของแอปใดแอปหนึ่ง
const SYSTEM_PAGES = {
  [HOME]: { title: 'หน้าหลัก', section: 'home-page', load: () => renderHome() },
  settings: { title: 'Settings', section: 'settings-page' },
  members: { title: 'Members', section: 'members-page', load: () => showMembers(user.id) },
};

const PAGES = { ...SYSTEM_PAGES };
for (const module of MODULES) {
  for (const [key, page] of Object.entries(module.pages)) {
    if (Object.hasOwn(PAGES, key)) throw new Error(`ชื่อหน้าซ้ำ: ${key}`);
    PAGES[key] = page;
  }
}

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
  if (key === 'members' && user.role !== 'admin') return HOME;
  return Object.hasOwn(PAGES, key) ? key : HOME;
};

/** ส่งให้ฟังก์ชันโหลดของแต่ละหน้า (ดูไฟล์ index.js ในแต่ละโมดูล) */
const pageContext = {
  get date() { return selectedDate; },
  setDate: (date) => setDate(date),
  openDay: (date) => openDay(date),
};

/** เมนูซ้าย: สร้างจากรายการโมดูล */
function buildNav() {
  const nav = $('#module-nav');
  nav.replaceChildren(...MODULES.flatMap((module) => [
    el('p', { class: 'nav-label' }, module.title),
    ...Object.entries(module.pages).filter(([, page]) => page.icon).map(([key, page]) => el('a', { href: `#${key}` },
      el('i', { 'data-lucide': page.icon }), page.title)),
  ]));
  icons();
}

function renderHome() {
  const name = $('#display-name').textContent;
  $('#home-greeting').textContent = `สวัสดี ${name}`;
  $('#home-modules').replaceChildren(...MODULES.map((module) => el('article', { class: 'card' },
    el('h2', {}, el('i', { 'data-lucide': module.icon }), module.title),
    el('p', { class: 'muted' }, module.description),
    el('ul', { class: 'list' }, Object.entries(module.pages).filter(([, page]) => page.icon).map(([key, page]) => el('li', {},
      el('a', { class: 'grow text-link', href: `#${key}` }, page.title)))))));
  icons();
}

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
  const { title, section, load, dated } = PAGES[key];
  $('#page-title').textContent = title;
  document.querySelectorAll('.content > section').forEach((node) => { node.hidden = node.id !== section; });
  $('#date-bar').hidden = !dated;
  showDateBar();
  pageError();
  document.querySelectorAll('nav a').forEach((link) => {
    if (link.getAttribute('href') === `#${key}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  setMenu(false);
  load?.(pageContext);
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
  buildNav();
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
