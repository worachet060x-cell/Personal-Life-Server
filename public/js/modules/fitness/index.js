// โมดูล Fitness: ลงทะเบียนหน้าและเมนูของแอปนี้ (app.js อ่านไฟล์นี้ ไม่ต้องรู้รายละเอียดข้างใน)
import { showDashboard } from './dashboard.js';
import { showDiary } from './diary.js';
import { showFoods } from './foods.js';
import { showGoals } from './goals.js';
import { showWater } from './water.js';
import { showBody } from './body.js';
import { showAnalytics } from './analytics.js';
import { showWorkout } from './workout.js';

export default {
  id: 'fitness',
  title: 'Fitness',
  icon: 'heart-pulse',
  description: 'แคลอรี่ โภชนาการ น้ำ ร่างกาย และแผนซ้อม',
  pages: {
    dashboard: { title: 'Dashboard', section: 'dashboard-page', icon: 'layout-dashboard', dated: true, load: (ctx) => showDashboard(ctx.date) },
    nutrition: { title: 'Nutrition', section: 'foods-page', icon: 'apple', load: () => showFoods() },
    'food-diary': { title: 'Food Diary', section: 'diary-page', icon: 'book-open', dated: true, load: (ctx) => showDiary(ctx.date, ctx.setDate) },
    goals: { title: 'Nutrition Goals', section: 'goals-page', icon: 'target', load: () => showGoals() },
    water: { title: 'Water Tracker', section: 'water-page', icon: 'droplet', dated: true, load: (ctx) => showWater(ctx.date) },
    body: { title: 'Body Tracking', section: 'body-page', icon: 'ruler', load: () => showBody() },
    analytics: { title: 'Analytics', section: 'analytics-page', icon: 'chart-column', load: (ctx) => showAnalytics(ctx.openDay) },
    workout: { title: 'Workout Planner', section: 'workout-page', icon: 'dumbbell', dated: true, load: (ctx) => showWorkout(ctx.date) },
  },
};
