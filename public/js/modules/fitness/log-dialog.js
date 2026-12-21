// หน้าต่างเพิ่ม/แก้รายการที่กิน
import { api } from '../../api.js';
import { $, el, num, macros, handleForm, clearMessages, latestOnly, debounce, today } from '../../ui.js';

const dialog = $('#log-dialog');
const form = $('#log-form');
const field = (name) => form.elements[name];

let mode = 'search';
let chosen = null; // อาหารที่เลือก (หรือข้อมูลของรายการที่กำลังแก้)
let editingId = null;
let onSaved = () => {};

function currentSource() {
  if (mode !== 'manual') return chosen;
  const read = (name) => Number(field(name).value) || 0;
  return {
    serving_size: read('serving_size'),
    serving_unit: field('serving_unit').value.trim(),
    calories_kcal: read('calories_kcal'),
    protein_g: read('protein_g'),
    carbs_g: read('carbs_g'),
    fat_g: read('fat_g'),
  };
}

// ตัวอย่างผลคำนวณ (ค่าที่บันทึกจริงฐานข้อมูลคำนวณเอง)
function preview() {
  const source = currentSource();
  const quantity = Number(field('quantity').value);
  $('#log-unit').textContent = source?.serving_unit ? `(${source.serving_unit})` : '';
  if (!source?.serving_size || !(quantity > 0)) {
    $('#log-preview').textContent = '';
    return;
  }
  const scale = quantity / source.serving_size;
  const eaten = Object.fromEntries(['calories_kcal', 'protein_g', 'carbs_g', 'fat_g'].map((k) => [k, source[k] * scale]));
  $('#log-preview').textContent = `${num(eaten.calories_kcal)} kcal · ${macros(eaten)}`;
}

function choose(food) {
  chosen = food;
  $('#log-chosen').hidden = !food;
  $('#log-chosen').textContent = food ? `เลือก: ${food.name}` : '';
  if (food) field('quantity').value = food.serving_size;
  $('#log-results').querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-pressed', String(Number(button.dataset.id) === food?.id));
  });
  preview();
}

const search = latestOnly(
  async (q) => {
    try {
      return await api('GET', `/foods?q=${encodeURIComponent(q)}`);
    } catch (error) {
      return { foods: [], error };
    }
  },
  ({ foods, error }) => {
    const empty = error ? error.message : 'ไม่พบอาหาร ลองแท็บ "กรอกเอง"';
    $('#log-results').replaceChildren(...(foods.length
      ? foods.map((food) => el('li', {}, el(
        'button',
        { type: 'button', 'data-id': food.id, 'aria-pressed': String(food.id === chosen?.id), onclick: () => choose(food) },
        el('span', {}, `${food.is_favorite ? '★ ' : ''}${food.name}`),
        el('small', { class: 'muted' }, `${num(food.calories_kcal)} kcal / ${num(food.serving_size)} ${food.serving_unit}`),
      )))
      : [el('li', { class: 'muted pad' }, empty)]));
  },
);

function setMode(next) {
  mode = next;
  $('#log-search').hidden = mode !== 'search';
  $('#log-manual').hidden = mode !== 'manual';
  $('#log-tabs').hidden = mode === 'edit';
  $('#log-tabs').querySelectorAll('button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
  });
  if (mode !== 'edit') choose(mode === 'search' ? chosen : null);
  preview();
}

/** เปิดเพื่อเพิ่ม ({ date, meal, food }) หรือแก้ ({ log }) */
export function openLogDialog({ date, meal, food, log, saved }) {
  form.reset();
  clearMessages(form);
  onSaved = saved;
  editingId = log?.id ?? null;
  chosen = null;
  $('#log-title').textContent = log ? 'แก้ไขรายการ' : 'เพิ่มรายการ';
  field('log_date').max = today();
  field('log_date').value = log?.log_date ?? date ?? today();
  field('meal_type').value = log?.meal_type ?? meal ?? 'breakfast';
  $('#log-results').replaceChildren();

  if (log) {
    chosen = { ...log, name: log.food_name };
    // ค่าที่เก็บในรายการเป็นยอดที่กิน: แปลงกลับเป็นค่าต่อหน่วยบริโภคเพื่อแสดงตัวอย่าง
    for (const key of ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g']) {
      chosen[key] = log[key] * (log.serving_size / log.quantity);
    }
    setMode('edit');
    $('#log-chosen').hidden = false;
    $('#log-chosen').textContent = log.food_name;
    field('quantity').value = log.quantity;
    preview();
  } else {
    setMode('search');
    if (food) choose(food);
    search(food?.name ?? '');
    $('#log-query').value = food?.name ?? '';
  }
  dialog.showModal();
}

handleForm(form, async (data) => {
  const entry = { quantity: data.quantity, meal_type: data.meal_type, log_date: data.log_date };
  if (mode === 'edit') {
    await api('PUT', `/food-logs/${editingId}`, entry);
  } else if (mode === 'manual') {
    await api('POST', '/food-logs', { ...data, ...entry, save_to_my_foods: data.save_to_my_foods === 'on' });
  } else if (chosen) {
    await api('POST', '/food-logs', { ...entry, food_item_id: chosen.id });
  } else {
    throw Object.assign(new Error('เลือกอาหารจากรายการก่อน'), { fields: {} });
  }
  dialog.close();
  await onSaved(entry);
});

$('#log-tabs').addEventListener('click', (event) => {
  const next = event.target.closest('button')?.dataset.mode;
  if (next) setMode(next);
});
$('#log-query').addEventListener('input', debounce((event) => search(event.target.value.trim())));
$('#log-query').addEventListener('keydown', (event) => { if (event.key === 'Enter') event.preventDefault(); });
form.addEventListener('input', preview);

for (const node of document.querySelectorAll('dialog [data-close]')) {
  node.addEventListener('click', () => node.closest('dialog').close());
}

