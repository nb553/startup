const Database = require('better-sqlite3');
let foodDb = null;
try {
  foodDb = new Database(require('path').join(__dirname, 'foods.db'), { readonly: true });
  console.log('Food database loaded');
} catch (err) {
  console.log('Food database not available:', err.message);
}

const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const uuid = require('uuid');
const DB = require('./database.js');
const app = express();

const authCookieName = 'token';

// Parse JSON bodies and cookies for every request
app.use(express.json());
app.use(cookieParser());

// Application data lives in MongoDB now (see database.js)

// All service endpoints live under /api
const apiRouter = express.Router();
app.use(`/api`, apiRouter);

// CreateAuth: register a new user
apiRouter.post('/auth/create', async (req, res) => {
  if (!req.body.email || !req.body.password) {
    res.status(400).send({ msg: 'Email and password are required' });
    return;
  }
  if (await DB.getUser(req.body.email)) {
    res.status(409).send({ msg: 'Existing user' });
  } else {
    const user = await createUser(req.body.email, req.body.password);
    setAuthCookie(res, user.token);
    res.send({ email: user.email });
  }
});

// GetAuth: login an existing user
apiRouter.post('/auth/login', async (req, res) => {
  if (!req.body.email || !req.body.password) {
    res.status(400).send({ msg: 'Email and password are required' });
    return;
  }
  const user = await DB.getUser(req.body.email);
  if (user) {
    if (await bcrypt.compare(req.body.password, user.password)) {
      user.token = uuid.v4();
      await DB.updateUser(user);
      setAuthCookie(res, user.token);
      res.send({ email: user.email });
      return;
    }
  }
  res.status(401).send({ msg: 'Unauthorized' });
});

// DeleteAuth: logout a user
apiRouter.delete('/auth/logout', async (req, res) => {
  const user = await DB.getUserByToken(req.cookies[authCookieName]);
  if (user) {
    await DB.updateUserRemoveAuth(user);
  }
  res.clearCookie(authCookieName);
  res.status(204).end();
});

// Middleware to verify that the user is authorized to call an endpoint
const verifyAuth = async (req, res, next) => {
  const user = await DB.getUserByToken(req.cookies[authCookieName]);
  if (user) {
    req.user = user;
    next();
  } else {
    res.status(401).send({ msg: 'Unauthorized' });
  }
};

// GetMe: return the authenticated user (requires an auth token)
apiRouter.get('/user/me', verifyAuth, (req, res) => {
  res.send({ email: req.user.email });
});

// Get my allergen list
apiRouter.get('/my/allergens', verifyAuth, (req, res) => {
  res.send(req.user.allergens);
});

// Replace my allergen list
apiRouter.put('/my/allergens', verifyAuth, async (req, res) => {
  req.user.allergens = req.body;
  await DB.updateUser(req.user);
  res.send(req.user.allergens);
});


// Get my nutrition goals
apiRouter.get('/my/goals', verifyAuth, (req, res) => {
  res.send(req.user.goals);
});

// Replace my nutrition goals
apiRouter.put('/my/goals', verifyAuth, async (req, res) => {
  req.user.goals = req.body;
  await DB.updateUser(req.user);
  res.send(req.user.goals);
});

// Get my food log
apiRouter.get('/my/foodlog', verifyAuth, (req, res) => {
  res.send(req.user.foodLog || []);
});

// Replace my food log
apiRouter.put('/my/foodlog', verifyAuth, async (req, res) => {
  req.user.foodLog = req.body;
  await DB.updateUser(req.user);
  res.send(req.user.foodLog);
});

apiRouter.get('/food/search', verifyAuth, (req, res) => {
  if (!foodDb) {
    res.status(503).send({ msg: 'Food database is not loaded on the server' });
    return;
  }
  const q = (req.query.q || '').trim();
  const tokens = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) {
    res.status(400).send({ msg: 'Type a food or brand name to search' });
    return;
  }
  const match = tokens.map((t) => `"${t}"*`).join(' AND ');
  const prefix = `${tokens[0].toUpperCase()}%`;
  const rows = foodDb.prepare(`
    SELECT f.id, f.name, f.brand, f.serving
    FROM foods f
    JOIN foods_fts ON foods_fts.rowid = f.id
    WHERE foods_fts MATCH ?
    ORDER BY (UPPER(f.name) LIKE ?) DESC, LENGTH(f.name) ASC
    LIMIT 20
  `).all(match, prefix);
  res.send({ candidates: rows });
});

apiRouter.get('/food/item', verifyAuth, (req, res) => {
  if (!foodDb) {
    res.status(503).send({ msg: 'Food database is not loaded on the server' });
    return;
  }
  const id = Number(req.query.id);
  if (!Number.isInteger(id)) {
    res.status(400).send({ msg: 'A food id is required' });
    return;
  }
  const row = foodDb.prepare('SELECT * FROM foods WHERE id = ?').get(id);
  if (!row) {
    res.status(404).send({ msg: 'Food not found' });
    return;
  }
  res.send({
    id: row.id,
    name: row.name,
    brand: row.brand,
    upc: row.upc,
    serving: row.serving,
    nutritionBasis: row.basis,
    nutrition: JSON.parse(row.nutrition),
    ingredients: row.ingredients,
  });
});

// Get the households I belong to
apiRouter.get('/households', verifyAuth, async (req, res) => {
  res.send(await DB.getHouseholds(req.user.email));
});

// Create a household
apiRouter.post('/households', verifyAuth, async (req, res) => {
  const household = {
    id: uuid.v4(),
    name: req.body.name,
    code: uuid.v4().slice(0, 8),
    members: [req.user.email],
    recipes: [],
  };
  await DB.addHousehold(household);
  res.status(201).send(household);
});

// Join a household by invite code
apiRouter.post('/households/join', verifyAuth, async (req, res) => {
  const household = await DB.getHouseholdByCode(req.body.code);
  if (!household) {
    res.status(404).send({ msg: 'Household not found' });
    return;
  }
  if (!household.members.includes(req.user.email)) {
    household.members.push(req.user.email);
    await DB.updateHousehold(household);
  }
  res.send(household);
});

// Find a household by id, but only if the user belongs to it
async function findMyHousehold(req) {
  const household = await DB.getHouseholdById(req.params.id);
  if (!household || !household.members.includes(req.user.email)) {
    return null;
  }
  return household;
}

// Get the allergen lists of everyone in a household I belong to
apiRouter.get('/households/:id/allergens', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const members = [];
  for (const email of household.members) {
    const user = await DB.getUser(email);
    members.push({ email: email, allergens: user ? user.allergens : [] });
  }
  res.send(members);
});

// Get a household's recipes
apiRouter.get('/households/:id/recipes', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  res.send(household.recipes);
});

// Add a recipe to a household
apiRouter.post('/households/:id/recipes', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const recipe = {
    id: uuid.v4(),
    name: req.body.name,
    image: req.body.image || null,
    sodium: req.body.sodium || 0,
    calories: req.body.calories || 0,
    extraNutrition: req.body.extraNutrition || '',
    nutritionDetails: req.body.nutritionDetails || null,
    substitutes: Array.isArray(req.body.substitutes) ? req.body.substitutes : [],
    ingredients: req.body.ingredients,
  };

  household.recipes.push(recipe);
  await DB.updateHousehold(household);
  res.status(201).send(recipe);
});

// Delete a recipe from a household
apiRouter.delete('/households/:id/recipes/:recipeId', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  household.recipes = household.recipes.filter((r) => r.id !== req.params.recipeId);
  await DB.updateHousehold(household);
  res.status(204).end();
});


// Open Food Facts ingredients taxonomy: their maintained family tree
// of ingredients (whey -> dairy, spice -> paprika, ...). Loaded once
// at startup so Lookup can break down hard-to-read ingredient names
// without any hand-written synonym lists.
let taxonomy = null;
let taxonomyChildren = {};
let taxonomyByName = {};
fetch('https://static.openfoodfacts.org/data/taxonomies/ingredients.json')
  .then((r) => r.json())
  .then((data) => {
    taxonomy = data;
    for (const [id, node] of Object.entries(data)) {
      for (const parent of node.parents || []) {
        if (!taxonomyChildren[parent]) taxonomyChildren[parent] = [];
        taxonomyChildren[parent].push(id);
      }
      const names = [];
      if (node.name && node.name.en) names.push(node.name.en);
      if (node.synonyms && Array.isArray(node.synonyms.en)) names.push(...node.synonyms.en);
      for (const name of names) {
        taxonomyByName[name.toLowerCase()] = id;
      }
    }
  })
  .catch((err) => {
    console.error('Failed to load the Open Food Facts taxonomy:', err.message);
    taxonomy = null;
  });

function taxonomyName(id) {
  id = id.toLowerCase();
  const node = taxonomy && taxonomy[id];
  return node && node.name && node.name.en
    ? node.name.en
    : id.replace(/^en:/, '').replace(/-/g, ' ');
}

function taxonomyAncestors(id) {
  id = id.toLowerCase();
  const names = [];
  const seen = new Set([id]);
  let frontier = [id];
  while (frontier.length > 0) {
    const next = [];
    for (const current of frontier) {
      const node = taxonomy && taxonomy[current];
      for (const parent of (node && node.parents) || []) {
        if (!seen.has(parent)) {
          seen.add(parent);
          names.push(taxonomyName(parent));
          next.push(parent);
        }
      }
    }
    frontier = next;
  }
  return names;
}

function taxonomyHiddenTerms(id, terms) {
  if (!taxonomy) return [];
  id = id.toLowerCase();
  const found = [];
  const seen = new Set([id]);
  let frontier = [id];
  while (frontier.length > 0 && seen.size < 500) {
    const next = [];
    for (const current of frontier) {
      for (const child of taxonomyChildren[current] || []) {
        if (seen.has(child)) continue;
        seen.add(child);
        next.push(child);
        const childName = taxonomyName(child).toLowerCase();
        for (const term of terms) {
          if ((childName.includes(term) || term.includes(childName)) && !found.includes(term)) {
            found.push(term);
          }
        }
      }
    }
    frontier = next;
  }
  return found;
}


// Break down ingredients against the taxonomy: family chain for
// each, plus household terms hiding inside broad categories.
apiRouter.get('/food/explain', verifyAuth, (req, res) => {
  const ids = (req.query.ids || '').split(',').filter(Boolean);
  const names = (req.query.names || '').split('|').filter(Boolean);
  const terms = (req.query.terms || '')
    .split(',')
    .filter(Boolean)
    .map((t) => t.toLowerCase());
  const out = {};
  for (const id of ids) {
    out[id] = {
      name: taxonomyName(id),
      ancestors: taxonomyAncestors(id),
      hiddenTerms: taxonomyHiddenTerms(id, terms),
    };
  }
  for (const name of names) {
    const lower = name.toLowerCase();
    const id = taxonomyByName[lower] || taxonomyByName[lower.replace(/s$/, '')] || taxonomyByName[`${lower}s`];
    out[name] = id
      ? { name: taxonomyName(id), ancestors: taxonomyAncestors(id), hiddenTerms: taxonomyHiddenTerms(id, terms) }
      : { name, ancestors: [], hiddenTerms: [] };
  }
  res.send(out);
});


// Serve the frontend files once deployed
app.use(express.static('public'));

// Default error handler
app.use(function (err, req, res, next) {
  res.status(500).send({ type: err.name, message: err.message });
});

// Return the application's default page if the path is unknown
app.use((_req, res) => {
  res.sendFile('index.html', { root: 'public' });
});

async function createUser(email, password) {
  const passwordHash = await bcrypt.hash(password, 10);

  const user = {
    email: email,
    password: passwordHash,
    token: uuid.v4(),
    allergens: [],
    goals: [],
    foodLog: []
  };
  await DB.addUser(user);

  return user;
}

// setAuthCookie in the HTTP response
function setAuthCookie(res, authToken) {
  res.cookie(authCookieName, authToken, {
    secure: true,
    httpOnly: true,
    sameSite: 'strict',
  });
}

const port = process.argv.length > 2 ? process.argv[2] : 4000;
app.listen(port, () => {
  console.log(`Listening on port ${port}`);
});
