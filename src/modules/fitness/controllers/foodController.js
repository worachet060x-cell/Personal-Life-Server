const foodService = require('../services/foodService');
const { parseFood, parseId } = require('../utils/foodValidators');

async function search(req, res) {
  const { q, favorites, mine } = req.query;
  const foods = await foodService.searchFoods(req.session.userId, {
    q: typeof q === 'string' ? q.trim().slice(0, 150) : '',
    favorites: favorites === '1',
    mine: mine === '1',
  });
  res.json({ foods });
}

async function getOne(req, res) {
  res.json({ food: await foodService.getFood(req.session.userId, parseId(req.params.id)) });
}

async function create(req, res) {
  res.status(201).json({ food: await foodService.createFood(req.session.userId, parseFood(req.body ?? {})) });
}

async function update(req, res) {
  const id = parseId(req.params.id);
  res.json({ food: await foodService.updateFood(req.session.userId, id, parseFood(req.body ?? {})) });
}

async function remove(req, res) {
  await foodService.deleteFood(req.session.userId, parseId(req.params.id));
  res.status(204).end();
}

const favorite = (value) => async (req, res) => {
  await foodService.setFavorite(req.session.userId, parseId(req.params.id), value);
  res.status(204).end();
};

module.exports = { search, getOne, create, update, remove, addFavorite: favorite(true), removeFavorite: favorite(false) };
