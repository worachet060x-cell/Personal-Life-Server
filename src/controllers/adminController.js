const adminService = require('../services/adminService');
const { parseNewMember, parsePasswordReset, throwIfInvalid } = require('../utils/validators');
const { parseId } = require('../utils/foodValidators');

async function listUsers(req, res) {
  res.json({ users: await adminService.listUsers() });
}

async function createUser(req, res) {
  const member = parseNewMember(req.body ?? {});
  res.status(201).json({ user: await adminService.createMember(member) });
}

async function resetPassword(req, res) {
  const id = parseId(req.params.id);
  const password = parsePasswordReset(req.body ?? {});
  await adminService.resetPassword(req.user.id, id, password);
  res.status(204).end();
}

async function setActive(req, res) {
  const id = parseId(req.params.id);
  const active = req.body?.is_active;
  throwIfInvalid(typeof active === 'boolean' ? {} : { is_active: 'ต้องเป็น true หรือ false' });
  res.json({ user: await adminService.setActive(req.user.id, id, active) });
}

module.exports = { listUsers, createUser, resetPassword, setActive };
