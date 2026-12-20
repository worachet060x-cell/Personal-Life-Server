const profileService = require('../services/profileService');
const { parseProfile } = require('../utils/validators');

async function getProfile(req, res) {
  res.json({ profile: await profileService.getProfile(req.session.userId) });
}

async function updateProfile(req, res) {
  const changes = parseProfile(req.body ?? {});
  res.json({ profile: await profileService.updateProfile(req.session.userId, changes) });
}

module.exports = { getProfile, updateProfile };
