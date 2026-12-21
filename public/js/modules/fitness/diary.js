import { api } from '../../api.js';
import { $, MEALS, el, icon, icons, iconButton, num, macros, latestOnly, pageError, act } from '../../ui.js';
import { openLogDialog } from './log-dialog.js';

let date;
let onDateSaved;

// ถ้าบันทึกลงวันอื่น ให้ตามไปดูวันนั้น
const saved = (entry) => (entry.log_date === date ? showDiary(date, onDateSaved) : onDateSaved(entry.log_date));

function row(log) {
  return el('li', {},
    el('span', { class: 'grow' },
      log.food_name,
      el('small', { class: 'muted block' }, `${num(log.quantity)} ${log.serving_unit} · ${macros(log)}`)),
    el('strong', {}, `${num(log.calories_kcal)} kcal`),
    iconButton('pencil', `แก้ไข ${log.food_name}`, () => openLogDialog({ log, saved })),
    iconButton('trash-2', `ลบ ${log.food_name}`, () => act(async () => {
      if (!window.confirm(`ลบ "${log.food_name}" ?`)) return;
      await api('DELETE', `/food-logs/${log.id}`);
      await showDiary(date, onDateSaved);
    })));
}

function render(data) {
  if (!data) return;
  const total = data.logs.reduce((sum, log) => sum + log.calories_kcal, 0);
  $('#diary-page').replaceChildren(
    el('p', { class: 'day-total' }, 'รวมทั้งวัน ', el('strong', {}, `${num(total)} kcal`)),
    ...Object.entries(MEALS).map(([meal, title]) => {
      const logs = data.logs.filter((log) => log.meal_type === meal);
      return el('article', { class: 'card meal' },
        el('div', { class: 'meal-head' },
          el('h2', {}, title),
          el('span', { class: 'muted grow' }, `${num(logs.reduce((sum, log) => sum + log.calories_kcal, 0))} kcal`),
          el('button', { type: 'button', 'aria-label': `เพิ่มรายการ${title}`, onclick: () => openLogDialog({ date, meal, saved }) }, icon('plus'), 'เพิ่ม')),
        logs.length ? el('ul', { class: 'list' }, logs.map(row)) : el('p', { class: 'muted' }, 'ยังไม่มีรายการ'));
    }),
  );
  icons();
}

const load = latestOnly(async (day) => {
  pageError();
  try {
    return await api('GET', `/food-logs?date=${day}`);
  } catch (error) {
    pageError(error);
    $('#diary-page').replaceChildren();
    return null;
  }
}, render);

export function showDiary(day, changeDate) {
  if (day !== date) $('#diary-page').replaceChildren(el('p', { class: 'muted' }, 'กำลังโหลด…'));
  date = day;
  onDateSaved = changeDate;
  return load(day);
}
