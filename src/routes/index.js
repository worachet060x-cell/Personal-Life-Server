const express = require('express');
const { getHealth } = require('../controllers/healthController');
const auth = require('../controllers/authController');
const profile = require('../controllers/profileController');
const foods = require('../controllers/foodController');
const foodLogs = require('../controllers/foodLogController');
const nutrition = require('../controllers/nutritionController');
const water = require('../controllers/waterController');
const body = require('../controllers/bodyController');
const analytics = require('../controllers/analyticsController');
const admin = require('../controllers/adminController');
const workout = require('../controllers/workoutController');
const finance = require('../controllers/financeController');
const { createSessionMiddleware } = require('../config/session');
const { requireAuth, requireAdmin, requireRegistrationOpen } = require('../middleware/auth');
const { verifyCsrf } = require('../middleware/csrf');
const limits = require('../middleware/rateLimits');

const router = express.Router();

// health ไม่ต้องใช้ session จึงตอบได้แม้ฐานข้อมูลล่ม
router.get('/health', getHealth);

router.use(createSessionMiddleware());
router.use(verifyCsrf);

// ---------- ไม่ต้อง login ----------
router.get('/auth/csrf', auth.getCsrf);
router.post('/auth/register', requireRegistrationOpen, limits.registerLimiter, auth.register);
router.post('/auth/login', limits.loginIpLimiter, limits.loginAccountLimiter, auth.login);

// ---------- ทุกอย่างใต้บรรทัดนี้ต้อง login (endpoint ใหม่ถูกป้องกันโดยอัตโนมัติ) ----------
router.use(requireAuth);

router.get('/auth/me', auth.me);
router.post('/auth/logout', auth.logout);
router.put('/auth/password', limits.passwordLimiter, auth.changePassword);
router.get('/profile', profile.getProfile);
router.put('/profile', profile.updateProfile);

router.get('/foods', foods.search);
router.post('/foods', foods.create);
router.get('/foods/:id', foods.getOne);
router.put('/foods/:id', foods.update);
router.delete('/foods/:id', foods.remove);
router.put('/foods/:id/favorite', foods.addFavorite);
router.delete('/foods/:id/favorite', foods.removeFavorite);

router.get('/food-logs', foodLogs.list);
router.post('/food-logs', foodLogs.create);
router.put('/food-logs/:id', foodLogs.update);
router.delete('/food-logs/:id', foodLogs.remove);

router.get('/nutrition/goals', nutrition.getGoal);
router.put('/nutrition/goals', nutrition.saveGoal);
router.post('/nutrition/goals/recommended', nutrition.applyRecommended);
router.put('/nutrition/water-goal', nutrition.saveWaterGoal);

router.get('/analytics/summary', analytics.summary);
router.get('/analytics/workouts', analytics.workouts);
router.get('/analytics/workouts/exercises/:id', analytics.exerciseProgress);
router.get('/analytics/weekly', analytics.weekly);
router.get('/analytics/monthly', analytics.monthly);

router.get('/water-logs', water.list);
router.post('/water-logs', water.create);
router.put('/water-logs/:id', water.update);
router.delete('/water-logs/:id', water.remove);

router.get('/body-metrics', body.list);
router.post('/body-metrics', body.create);
router.put('/body-metrics/:id', body.update);
router.delete('/body-metrics/:id', body.remove);
router.get('/dashboard', nutrition.getDashboard);

router.get('/exercises', workout.listExercises);
router.post('/exercises', workout.createExercise);
router.put('/exercises/:id', workout.updateExercise);
router.delete('/exercises/:id', workout.removeExercise);
router.get('/workout-plans', workout.listPlans);
router.post('/workout-plans', workout.createPlan);
router.put('/workout-plans/:id', workout.updatePlan);
router.delete('/workout-plans/:id', workout.removePlan);
router.get('/workouts', workout.listSessions);
router.get('/workouts/records', workout.records);
router.post('/workouts', workout.createSession);
router.get('/workouts/:id', workout.getSession);
router.put('/workouts/:id', workout.updateSession);
router.delete('/workouts/:id', workout.removeSession);

// ---------- Personal Finance ----------
router.get('/finance/categories', finance.listCategories);
router.post('/finance/categories', finance.createCategory);
router.put('/finance/categories/:id', finance.renameCategory);
router.delete('/finance/categories/:id', finance.removeCategory);
router.get('/finance/transactions', finance.listTransactions);
router.post('/finance/transactions', finance.createTransaction);
router.put('/finance/transactions/:id', finance.updateTransaction);
router.delete('/finance/transactions/:id', finance.removeTransaction);
router.get('/finance/summary', finance.summary);
router.get('/finance/debts', finance.listDebts);
router.post('/finance/debts', finance.createDebt);
router.put('/finance/debts/:id', finance.updateDebt);
router.delete('/finance/debts/:id', finance.removeDebt);
router.post('/finance/debts/:id/payments', finance.addPayment);
router.delete('/finance/debt-payments/:id', finance.removePayment);

// ---------- ผู้ดูแลระบบ: จัดการบัญชีเท่านั้น ไม่มีทางอ่านข้อมูลสุขภาพของคนอื่น ----------
router.use('/admin', requireAdmin);
router.get('/admin/users', admin.listUsers);
router.post('/admin/users', admin.createUser);
router.put('/admin/users/:id/password', admin.resetPassword);
router.put('/admin/users/:id/active', admin.setActive);

module.exports = router;
