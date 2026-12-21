// หน้าผู้ดูแล: เพิ่มสมาชิก รีเซ็ตรหัสผ่าน ปิด/เปิดบัญชี
import { api } from '../api.js';
import { $, el, icons, pageError, act, handleForm, clearMessages, showSuccess, latestOnly } from '../ui.js';

const dialog = $('#reset-dialog');
let myId;
let resetTarget;

function openReset(member) {
  resetTarget = member;
  $('#reset-form').reset();
  clearMessages($('#reset-form'));
  $('#reset-title').textContent = `ตั้งรหัสผ่านใหม่: ${member.username}`;
  dialog.showModal();
}

const toggle = (member) => act(async () => {
  if (member.is_active && !window.confirm(`ปิดใช้งานบัญชี "${member.username}" ?`)) return;
  await api('PUT', `/admin/users/${member.id}/active`, { is_active: !member.is_active });
  await load();
});

function row(member) {
  const mine = member.id === myId;
  return el('li', {},
    el('span', { class: 'grow' },
      member.full_name || member.username,
      member.role === 'admin' && el('span', { class: 'badge accent' }, 'ผู้ดูแล'),
      mine && el('span', { class: 'badge' }, 'คุณ'),
      !member.is_active && el('span', { class: 'badge' }, 'ปิดใช้งาน'),
      el('small', { class: 'muted block' }, `${member.username} · ${member.email}`)),
    !mine && el('button', { type: 'button', onclick: () => openReset(member) }, 'ตั้งรหัสใหม่'),
    !mine && el('button', { type: 'button', onclick: () => toggle(member) }, member.is_active ? 'ปิดใช้งาน' : 'เปิดใช้งาน'));
}

const load = latestOnly(async () => {
  try {
    return await api('GET', '/admin/users');
  } catch (error) {
    pageError(error);
    return null;
  }
}, (data) => {
  if (!data) return;
  $('#members-list').replaceChildren(...data.users.map(row));
  icons();
});

export function showMembers(currentUserId) {
  myId = currentUserId;
  clearMessages($('#member-form'));
  return load();
}

handleForm($('#member-form'), async (data) => {
  const { user } = await api('POST', '/admin/users', data);
  $('#member-form').reset();
  showSuccess($('#member-form'), `เพิ่ม "${user.username}" แล้ว`);
  await load();
});

handleForm($('#reset-form'), async (data) => {
  await api('PUT', `/admin/users/${resetTarget.id}/password`, data);
  $('#reset-form').reset();
  dialog.close();
});
