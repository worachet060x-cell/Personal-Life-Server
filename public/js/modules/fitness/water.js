import { api } from '../../api.js';
import { $, el, icons, iconButton, num, shortDate, today, latestOnly, pageError, act, handleForm, showSuccess } from '../../ui.js';
import { barChart } from '../../charts.js';

let date;

const timeFormat = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });

const add = async (amount) => {
  await api('POST', '/water-logs', { amount_ml: amount, log_date: date });
  await load(date);
};

function row(log) {
  // เวลาบันทึกแสดงเฉพาะของวันนี้ (บันทึกย้อนหลังเวลาจะไม่ตรงกับตอนดื่ม)
  const when = date === today() ? `เวลา ${timeFormat.format(new Date(log.logged_at))}` : '';
  return el('li', {},
    el('span', { class: 'grow' }, `${num(log.amount_ml)} ml`, el('small', { class: 'muted block' }, when)),
    iconButton('pencil', `แก้ไขรายการ ${log.amount_ml} ml`, () => act(async () => {
      const value = window.prompt('ปริมาณน้ำ (ml)', log.amount_ml);
      if (value === null) return;
      await api('PUT', `/water-logs/${log.id}`, { amount_ml: value }).catch((error) => {
        throw new Error(error.fields?.amount_ml ?? error.message);
      });
      await load(date);
    })),
    iconButton('trash-2', `ลบรายการ ${log.amount_ml} ml`, () => act(async () => {
      await api('DELETE', `/water-logs/${log.id}`);
      await load(date);
    })));
}

function render(data) {
  if (!data) return;
  const percent = data.goal_ml ? Math.round((data.total_ml / data.goal_ml) * 100) : null;
  const fill = el('span');
  fill.style.width = `${Math.min(percent ?? 0, 100)}%`;

  $('#water-summary').replaceChildren(
    el('p', { class: 'big' }, num(data.total_ml), el('small', {}, data.goal_ml ? ` / ${num(data.goal_ml)} ml (${percent}%)` : ' ml')),
    el('div', { class: 'track', role: 'progressbar', 'aria-label': 'น้ำดื่ม', 'aria-valuenow': percent ?? 0, 'aria-valuemin': 0, 'aria-valuemax': 100 }, fill),
  );
  $('#water-list').replaceChildren(...(data.logs.length ? data.logs.map(row) : [el('li', { class: 'muted' }, 'ยังไม่มีรายการ')]));
  $('#water-goal-form').elements.water_ml.value = data.goal_ml ?? '';
  barChart($('#water-chart'), {
    labels: data.history.map((day) => shortDate(day.date)),
    values: data.history.map((day) => day.total_ml),
    target: data.goal_ml,
    unit: 'ml',
  });
  icons();
}

const load = latestOnly(async (day) => {
  pageError();
  try {
    return await api('GET', `/water-logs?date=${day}`);
  } catch (error) {
    pageError(error);
    return null;
  }
}, render);

export function showWater(day) {
  date = day;
  return load(day);
}

for (const button of document.querySelectorAll('[data-water]')) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    await act(() => add(Number(button.dataset.water)));
    button.disabled = false;
  });
}

handleForm($('#water-form'), async (data) => {
  await add(data.amount_ml);
  $('#water-form').reset();
});

handleForm($('#water-goal-form'), async (data) => {
  await api('PUT', '/nutrition/water-goal', data);
  showSuccess($('#water-goal-form'), 'บันทึกแล้ว (มีผลตั้งแต่วันนี้)');
  await load(date);
});
