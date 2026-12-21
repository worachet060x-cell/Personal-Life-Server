import { api } from '../../api.js';
import { $, el, num, handleForm, clearMessages, showSuccess, pageError, act } from '../../ui.js';

const form = $('#goals-form');
const NAMES = ['calories_kcal', 'protein_g', 'carbs_g', 'fat_g', 'water_ml'];

function fill(goal) {
  for (const name of NAMES) form.elements[name].value = goal?.[name] ?? '';
  $('#goal-source').textContent = !goal?.calories_kcal
    ? 'ยังไม่ได้ตั้งเป้าหมายอาหาร'
    : goal.is_custom ? 'ใช้ค่าที่ปรับเอง' : 'ใช้ค่าแนะนำจากการคำนวณ';
}

function renderCalculation(calc) {
  const stat = (label, value, note) => el('div', {}, el('dt', {}, label),
    el('dd', {}, value === null ? '–' : num(value), note ? el('small', {}, note) : null));
  const { recommended: r } = calc;

  const content = [
    el('dl', { class: 'calc' },
      stat('BMI', calc.bmi, calc.bmi_category),
      stat('BMR', calc.bmr, 'kcal/วัน ขณะพัก'),
      stat('TDEE', calc.tdee, 'kcal/วัน รวมกิจกรรม')),
    ...calc.notes.map((note) => el('p', { class: 'warning' }, note)),
    calc.missing.length
      ? el('p', {}, `กรอกเพิ่มเพื่อคำนวณ: ${calc.missing.join(', ')} `, el('a', { class: 'text-link', href: '#settings' }, 'ไปที่โปรไฟล์'))
      : null,
    r ? el('p', {}, el('strong', {}, `แนะนำ ${num(r.calories_kcal)} kcal`),
      ` · โปรตีน ${r.protein_g} · คาร์บ ${r.carbs_g} · ไขมัน ${r.fat_g} g · น้ำ ${num(r.water_ml)} ml`) : null,
    r ? el('button', {
      type: 'button',
      class: 'primary',
      onclick: () => act(async () => {
        clearMessages(form);
        fill((await api('POST', '/nutrition/goals/recommended')).goal);
        showSuccess(form, 'ใช้ค่าแนะนำแล้ว');
      }),
    }, 'ใช้ค่าแนะนำนี้') : null,
    el('p', { class: 'muted note' },
      'ใช้สูตร Mifflin-St Jeor และเกณฑ์ BMI สำหรับคนเอเชีย เป็นค่าประมาณ ไม่ใช่คำแนะนำทางการแพทย์ หากมีโรคประจำตัว ตั้งครรภ์ หรือให้นมบุตร ควรปรึกษาแพทย์ น้ำหนักหรือโปรไฟล์เปลี่ยนแล้วให้กดใช้ค่าแนะนำใหม่'),
  ];
  $('#calc-result').replaceChildren(...content.filter(Boolean));
}

export async function showGoals() {
  const button = form.querySelector('[type="submit"]');
  clearMessages(form);
  button.disabled = true; // ห้ามบันทึกก่อนโหลดค่าเดิมเสร็จ
  try {
    const { goal, calculation } = await api('GET', '/nutrition/goals');
    fill(goal);
    renderCalculation(calculation);
    button.disabled = false;
  } catch (error) {
    pageError(error);
  }
}

handleForm(form, async (data) => {
  fill((await api('PUT', '/nutrition/goals', data)).goal);
  showSuccess(form, 'บันทึกแล้ว');
});
