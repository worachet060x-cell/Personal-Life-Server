// เครื่องมือกลางของหน้าเว็บ ข้อความทั้งหมดใส่ผ่าน textContent / value (ห้าม innerHTML)
export const $ = (selector) => document.querySelector(selector);

export const MEALS = { breakfast: 'มื้อเช้า', lunch: 'มื้อกลางวัน', dinner: 'มื้อเย็น', snack: 'ของว่าง' };

const numberFormat = new Intl.NumberFormat('th-TH', { maximumFractionDigits: 1 });
export const num = (value) => numberFormat.format(value);

const moneyFormat = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money = (value) => moneyFormat.format(value);

export const macros = (item) => `โปรตีน ${num(item.protein_g)} · คาร์บ ${num(item.carbs_g)} · ไขมัน ${num(item.fat_g)} g`;

const bangkok = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });
export const today = () => bangkok.format(new Date());

export function shiftDate(date, days) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

const dayFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'UTC', day: 'numeric', month: 'short' });
export const shortDate = (date) => dayFormat.format(new Date(`${date}T00:00:00Z`));

/** สร้าง element: el('p', { class: 'muted', onclick }, 'ข้อความ', child) */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== false && value !== undefined) node.setAttribute(key, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

export const icon = (name) => el('i', { 'data-lucide': name });
export const icons = () => window.lucide.createIcons();

export const iconButton = (name, label, onclick, extra = '') => el(
  'button',
  { type: 'button', class: `icon ${extra}`, 'aria-label': label, title: label, onclick },
  icon(name),
);

export function pageError(error) {
  $('#page-error').textContent = error ? error.message : '';
}

/** ทำงานจากปุ่มในรายการ แสดง error ที่หัวหน้าเพจ */
export async function act(task) {
  pageError();
  try {
    await task();
  } catch (error) {
    pageError(error);
  }
}

export function clearMessages(form) {
  form.querySelectorAll('[data-error]').forEach((node) => { node.textContent = ''; });
  const message = form.querySelector('.form-message');
  message.textContent = '';
  message.classList.remove('success');
}

export function showSuccess(form, text) {
  const message = form.querySelector('.form-message');
  message.textContent = text;
  message.classList.add('success');
}

export function handleForm(form, submit) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('[type="submit"]');
    clearMessages(form);
    button.disabled = true;
    try {
      await submit(Object.fromEntries(new FormData(form)));
    } catch (error) {
      for (const [name, text] of Object.entries(error.fields || {})) {
        const target = form.querySelector(`[data-error="${name}"]`);
        if (target) target.textContent = text;
      }
      form.querySelector('.form-message').textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

/** เรียกซ้อนกันเร็วๆ (พิมพ์ค้นหา, กดเลื่อนวัน) ให้ใช้เฉพาะผลของครั้งล่าสุด */
export function latestOnly(load, render) {
  let sequence = 0;
  return async (...args) => {
    const mine = ++sequence;
    const result = await load(...args);
    if (mine === sequence) render(result, ...args);
  };
}

export function debounce(task, wait = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => task(...args), wait);
  };
}
