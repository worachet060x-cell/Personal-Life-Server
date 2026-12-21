// มองเห็นได้ = อาหารกลาง (user_id IS NULL) หรือของตัวเอง ; แก้/ลบได้ = ของตัวเองเท่านั้น
const pool = require('../../../config/database');
const HttpError = require('../../../utils/httpError');

const NUMERIC = ['serving_size', 'calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
const FIELDS = ['name', 'serving_size', 'serving_unit', 'calories_kcal', 'protein_g', 'carbs_g', 'fat_g'];
const MAX_RESULTS = 100;

const SELECT = `
  SELECT f.id, f.user_id, ${FIELDS.map((c) => `f.${c}`).join(', ')}, fav.food_item_id IS NOT NULL AS is_favorite
  FROM food_items f
  LEFT JOIN food_favorites fav ON fav.food_item_id = f.id AND fav.user_id = ?
  WHERE f.is_active = TRUE AND (f.user_id IS NULL OR f.user_id = ?)`;

function present({ user_id: owner, is_favorite: favorite, ...food }) {
  for (const key of NUMERIC) food[key] = Number(food[key]);
  return { ...food, is_own: owner !== null, is_favorite: Boolean(favorite) };
}

async function searchFoods(userId, { q = '', favorites = false, mine = false } = {}) {
  let sql = SELECT;
  const params = [userId, userId];
  if (q) {
    sql += ' AND f.name LIKE ?';
    params.push(`%${q.replace(/[\\%_]/g, '\\$&')}%`);
  }
  if (favorites) sql += ' AND fav.food_item_id IS NOT NULL';
  if (mine) {
    sql += ' AND f.user_id = ?';
    params.push(userId);
  }
  sql += ` ORDER BY is_favorite DESC, f.name LIMIT ${MAX_RESULTS}`;
  const [rows] = await pool.execute(sql, params);
  return rows.map(present);
}

async function getFood(userId, id, db = pool) {
  const [[row]] = await db.execute(`${SELECT} AND f.id = ?`, [userId, userId, id]);
  if (!row) throw new HttpError(404, 'ไม่พบอาหารนี้');
  return present(row);
}

async function requireOwnFood(userId, id) {
  const food = await getFood(userId, id);
  if (!food.is_own) throw new HttpError(403, 'อาหารกลางแก้ไขหรือลบไม่ได้');
  return food;
}

async function insertFood(userId, food, db = pool) {
  const [result] = await db.execute(
    `INSERT INTO food_items (user_id, ${FIELDS.join(', ')}) VALUES (?, ${FIELDS.map(() => '?').join(', ')})`,
    [userId, ...FIELDS.map((key) => food[key])],
  );
  return result.insertId;
}

async function createFood(userId, food) {
  return getFood(userId, await insertFood(userId, food));
}

async function updateFood(userId, id, food) {
  await requireOwnFood(userId, id);
  await pool.execute(
    `UPDATE food_items SET ${FIELDS.map((key) => `${key} = ?`).join(', ')} WHERE id = ? AND user_id = ?`,
    [...FIELDS.map((key) => food[key]), id, userId],
  );
  return getFood(userId, id);
}

/** soft delete: ประวัติการกินเก็บ snapshot ไว้แล้ว จึงไม่กระทบ */
async function deleteFood(userId, id) {
  await requireOwnFood(userId, id);
  await pool.execute('UPDATE food_items SET is_active = FALSE WHERE id = ? AND user_id = ?', [id, userId]);
  await pool.execute('DELETE FROM food_favorites WHERE food_item_id = ?', [id]);
}

async function setFavorite(userId, id, favorite) {
  await getFood(userId, id);
  const sql = favorite
    ? 'INSERT IGNORE INTO food_favorites (user_id, food_item_id) VALUES (?, ?)'
    : 'DELETE FROM food_favorites WHERE user_id = ? AND food_item_id = ?';
  await pool.execute(sql, [userId, id]);
}

module.exports = { searchFoods, getFood, insertFood, createFood, updateFood, deleteFood, setFavorite };
