// หน้า Nutrition: ฐานข้อมูลอาหาร รายการโปรด และอาหารของฉัน
import { api } from '../../api.js';
import { $, el, icons, iconButton, num, macros, latestOnly, debounce, pageError, act, handleForm, clearMessages } from '../../ui.js';
import { openLogDialog } from './log-dialog.js';

const dialog = $('#food-dialog');
const form = $('#food-form');
let editingId = null;

function openFoodDialog(food) {
  form.reset();
  clearMessages(form);
  editingId = food?.id ?? null;
  $('#food-title').textContent = food ? 'แก้ไขอาหาร' : 'เพิ่มอาหาร';
  if (food) {
    for (const [name, value] of Object.entries(food)) {
      if (form.elements[name]) form.elements[name].value = value;
    }
  }
  dialog.showModal();
}

function row(food) {
  const star = iconButton(
    'star',
    food.is_favorite ? `เอา ${food.name} ออกจากรายการโปรด` : `เพิ่ม ${food.name} ในรายการโปรด`,
    () => act(async () => {
      await api(food.is_favorite ? 'DELETE' : 'PUT', `/foods/${food.id}/favorite`);
      await showFoods();
    }),
    food.is_favorite ? 'starred' : '',
  );
  return el('li', {},
    star,
    el('span', { class: 'grow' },
      food.name,
      el('small', { class: 'muted block' },
        `${num(food.calories_kcal)} kcal / ${num(food.serving_size)} ${food.serving_unit} · ${macros(food)}`)),
    iconButton('plus', `บันทึกว่ากิน ${food.name}`, () => openLogDialog({ food, saved: (entry) => window.dispatchEvent(new CustomEvent('open-day', { detail: entry.log_date })) })),
    food.is_own ? iconButton('pencil', `แก้ไข ${food.name}`, () => openFoodDialog(food)) : null,
    food.is_own ? iconButton('trash-2', `ลบ ${food.name}`, () => act(async () => {
      if (!window.confirm(`ลบ "${food.name}" ออกจากอาหารของฉัน? ประวัติที่เคยบันทึกจะยังอยู่`)) return;
      await api('DELETE', `/foods/${food.id}`);
      await showFoods();
    })) : null);
}

const load = latestOnly(async () => {
  pageError();
  const params = new URLSearchParams({ q: $('#foods-search').value.trim() });
  if ($('#foods-filter').value) params.set($('#foods-filter').value, '1');
  try {
    return await api('GET', `/foods?${params}`);
  } catch (error) {
    pageError(error);
    return null;
  }
}, (data) => {
  if (!data) return;
  $('#foods-list').replaceChildren(...(data.foods.length
    ? data.foods.map(row)
    : [el('li', { class: 'muted' }, 'ไม่พบอาหาร')]));
  icons();
});

export const showFoods = () => load();

handleForm(form, async (data) => {
  await api(editingId ? 'PUT' : 'POST', editingId ? `/foods/${editingId}` : '/foods', data);
  dialog.close();
  await showFoods();
});

$('#food-new').addEventListener('click', () => openFoodDialog());
$('#foods-search').addEventListener('input', debounce(showFoods));
$('#foods-filter').addEventListener('change', showFoods);
