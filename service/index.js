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
const multer = require('multer');
const DB = require('./database.js');
const { peerProxy } = require('./peerProxy');
const app = express();

const authCookieName = 'token';

// Parse JSON bodies and cookies for every request
app.use(express.json());
app.use(cookieParser());

// Application data lives in MongoDB now (see database.js)

// All service endpoints live under /api
const apiRouter = express.Router();
app.use(`/api`, apiRouter);

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
  fileFilter: (_req, file, callback) => {
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    callback(allowedTypes.includes(file.mimetype) ? null : new Error('Upload a JPEG, PNG, or WebP image'), allowedTypes.includes(file.mimetype));
  },
});

function receiveImage(req, res, next) {
  imageUpload.single('photo')(req, res, (error) => {
    if (error) {
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      res.status(status).send({ msg: error.message || 'Could not read the uploaded image' });
      return;
    }
    if (req.file && !imageHasValidSignature(req.file)) {
      res.status(400).send({ msg: 'The uploaded file does not match its image type' });
      return;
    }
    next();
  });
}

function imageHasValidSignature(file) {
  const bytes = file.buffer;
  if (file.mimetype === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (file.mimetype === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (file.mimetype === 'image/webp') return bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  return false;
}

async function storeImage(file, ownerEmail, householdId = null) {
  if (!imageHasValidSignature(file)) {
    throw new Error('The uploaded file does not match its image type');
  }
  const image = {
    id: uuid.v4(),
    ownerEmail,
    householdId,
    mimeType: file.mimetype,
    data: file.buffer.toString('base64'),
    uploadedAt: new Date().toISOString(),
  };
  await DB.addUpload(image);
  return image;
}

function getUploadId(imageUrl) {
  return typeof imageUrl === 'string' ? imageUrl.match(/^\/api\/uploads\/([\w-]+)$/)?.[1] || null : null;
}

// CreateAuth: register a new user
apiRouter.post('/auth/create', async (req, res) => {
  if (!req.body.email || !req.body.password) {
    res.status(400).send({ msg: 'Email and password are required' });
    return;
  }
  if (await DB.getUser(req.body.email)) {
    res.status(409).send({ msg: 'Existing user' });
  } else {
    const user = await createUser(req.body.email, req.body.password, req.body.name);
    setAuthCookie(res, user.token);
    res.send({ email: user.email, name: user.name || '' });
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
      if (typeof req.body.name === 'string' && req.body.name.trim()) {
        user.name = req.body.name.trim();
      }
      user.token = uuid.v4();
      await DB.updateUser(user);
      setAuthCookie(res, user.token);
      res.send({ email: user.email, name: user.name || '' });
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
  res.send({ email: req.user.email, name: req.user.name || '' });
});

// Get my allergen list
apiRouter.get('/my/allergens', verifyAuth, (req, res) => {
  res.send(req.user.allergens);
});

// Replace my allergen list
apiRouter.put('/my/allergens', verifyAuth, async (req, res) => {
  const allowedLevels = ['Severe allergy', 'Mild allergy', 'Intolerance', 'Dietary preference'];
  if (!Array.isArray(req.body) || req.body.some((item) =>
    !item || typeof item.id !== 'string' || typeof item.name !== 'string' || !item.name.trim()
    || !allowedLevels.includes(item.level)
  )) {
    res.status(400).send({ msg: 'Each profile entry needs an id, name, and supported allergy or restriction type' });
    return;
  }
  const previous = Array.isArray(req.user.allergens) ? req.user.allergens : [];
  const changes = diffAllergenProfiles(previous, req.body);
  req.user.allergens = req.body;
  await DB.updateUser(req.user);
  if (changes.length > 0) await createHouseholdProfileAlerts(req.user.email, changes);
  res.send(req.user.allergens);
});

async function createHouseholdProfileAlerts(email, changes) {
  const households = await DB.getHouseholds(email);
  for (const household of households) {
    const alert = {
      id: uuid.v4(),
      type: 'allergen-profile-change',
      actorEmail: email,
      changes,
      createdAt: new Date().toISOString(),
      readBy: [],
    };
    household.alerts = [...(household.alerts || []), alert].slice(-100);
    await DB.updateHousehold(household);
  }
}

function diffAllergenProfiles(previous, next) {
  const identity = (item, index) => item.id || `${String(item.name || '').toLowerCase()}-${item.level || ''}-${index}`;
  const before = new Map(previous.map((item, index) => [identity(item, index), item]));
  const after = new Map(next.map((item, index) => [identity(item, index), item]));
  const changes = [];
  for (const [key, item] of before) {
    const replacement = after.get(key);
    if (!replacement) {
      changes.push({ action: 'removed', name: item.name, level: item.level });
    } else if (item.name !== replacement.name || item.level !== replacement.level) {
      changes.push({
        action: 'updated',
        name: replacement.name,
        previousName: item.name,
        level: replacement.level,
        previousLevel: item.level,
      });
    }
  }
  for (const [key, item] of after) {
    if (!before.has(key)) changes.push({ action: 'added', name: item.name, level: item.level });
  }
  return changes;
}


// Get my nutrition goals
apiRouter.get('/my/goals', verifyAuth, (req, res) => {
  res.send(req.user.goals);
});

// Replace my nutrition goals
apiRouter.put('/my/goals', verifyAuth, async (req, res) => {
  const validNutrients = ['Sodium (mg)', 'Calories (kcal)', 'Carbs (g)', 'Protein (g)', 'Sugar (g)', 'Fiber (g)', 'Fat (g)'];
  const validTypes = ['Minimum needed per day', 'Maximum limit per day'];
  if (!Array.isArray(req.body) || req.body.some((goal) =>
    !goal || !validNutrients.includes(goal.nutrient) || !validTypes.includes(goal.goalType)
    || !['string', 'number'].includes(typeof goal.amount)
    || !Number.isFinite(Number(goal.amount)) || Number(goal.amount) < 0
  )) {
    res.status(400).send({ msg: 'Goals must include a supported nutrient, goal type, and non-negative amount' });
    return;
  }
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
  const q = (req.query.q || '').trim();
  const tokens = q.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.length === 0) {
    res.status(400).send({ msg: 'Type a food or brand name to search' });
    return;
  }
  const match = tokens.map((t) => `"${t}"*`).join(' AND ');
  const prefix = `${tokens[0].toUpperCase()}%`;
  if (!foodDb) {
    res.status(503).send({ msg: 'Food database is not loaded on the server' });
    return;
  }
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

function recipeAmountGrams(amount, ingredient) {
  const raw = String(amount || '').trim().toLowerCase();
  if (!raw) return 100;
  const match = /^(\d+\s+\d+\/\d+|\d+\/\d+|\d+(?:\.\d+)?)\s*(.*)$/i.exec(raw);
  if (!match) return 0;

  const quantityText = match[1].trim();
  const quantity = quantityText.includes(' ')
    ? Number(quantityText.split(' ')[0]) + Number(quantityText.split(' ')[1].split('/')[0]) / Number(quantityText.split(' ')[1].split('/')[1])
    : quantityText.includes('/')
      ? Number(quantityText.split('/')[0]) / Number(quantityText.split('/')[1])
      : Number(quantityText);
  const amountText = match[2].trim();
  const unitMatch = /^(fl\s*oz|fluid\s+ounces?|[a-z.]+)/i.exec(amountText);
  const unit = (unitMatch?.[1] || '').replace(/\.$/, '').replace(/\s+/g, ' ');
  const name = ingredient.toLowerCase();
  const countWeight = () => {
    if (/\b(egg|eggs)\b/.test(name)) return 50;
    if (/\b(clove|cloves)\b/.test(name)) return 3;
    if (/\b(banana|bananas)\b/.test(name)) return 118;
    if (/\b(apple|apples)\b/.test(name)) return 182;
    if (/\b(onion|onions)\b/.test(name)) return 110;
    if (/\b(tomato|tomatoes)\b/.test(name)) return 123;
    if (/\b(potato|potatoes)\b/.test(name)) return 150;
    if (/\b(carrot|carrots)\b/.test(name)) return 61;
    if (/\b(slice|slices|bread)\b/.test(name)) return 30;
    return 100;
  };
  const normalizedUnit = unit.replace(/s$/, '');
  const weightUnits = { g: 1, gram: 1, kg: 1000, kilogram: 1000, mg: 0.001, oz: 28.3495, ounce: 28.3495, lb: 453.592, lbs: 453.592, pound: 453.592 };
  if (!unit) {
    if (/^(?:each|whole|piece|pieces|egg|eggs|clove|cloves|slice|slices)$/.test(quantityText)) return quantity * countWeight();
    return quantity;
  }
  if (weightUnits[normalizedUnit] !== undefined) return quantity * weightUnits[normalizedUnit];
  if (/^(?:each|whole|piece|egg|clove|slice)$/.test(normalizedUnit)) return quantity * countWeight();

  const volumeMl = {
    ml: 1, milliliter: 1, l: 1000, liter: 1000,
    tsp: 4.92892, teaspoon: 4.92892,
    tbsp: 14.7868, tablespoon: 14.7868,
    cup: 236.588, 'fl oz': 29.5735, 'fluid ounce': 29.5735, pint: 473.176, quart: 946.353,
  }[normalizedUnit];
  if (volumeMl !== undefined) {
    let density = 1;
    if (/kosher salt/.test(name)) density = 0.8;
    else if (/\bsalt\b/.test(name)) density = 1.2;
    else if (/flour/.test(name)) density = 0.53;
    else if (/brown sugar/.test(name)) density = 0.93;
    else if (/sugar/.test(name)) density = 0.85;
    else if (/butter/.test(name)) density = 0.96;
    else if (/oil/.test(name)) density = 0.92;
    else if (/honey/.test(name)) density = 1.42;
    else if (/peanut butter/.test(name)) density = 1.06;
    else if (/spice|cinnamon|paprika/.test(name)) density = 0.45;
    return quantity * volumeMl * density;
  }
  return quantity;
}

function estimateRecipeNutrition(names, amounts = []) {
  const totals = {
    calories: 0,
    sodiumMg: 0,
    sugarG: 0,
    fiberG: 0,
    proteinG: 0,
    fatG: 0,
  };
  const ingredients = names.map((input, index) => {
    const tokens = input.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    if (tokens.length === 0) return { input, match: null, nutrition: null };

    const match = tokens.map((token) => `"${token}"*`).join(' AND ');
    const prefix = `${tokens[0].toUpperCase()}%`;
    const row = foodDb.prepare(`
      SELECT i.fdc_id, i.name, i.calories, i.sodium_mg, i.sugar_g,
             i.fiber_g, i.protein_g, i.fat_g
      FROM ingredients i
      JOIN ingredients_fts ON ingredients_fts.rowid = i.fdc_id
      WHERE ingredients_fts MATCH ?
      ORDER BY (UPPER(i.name) LIKE ?) DESC, LENGTH(i.name) ASC
      LIMIT 1
    `).get(match, prefix);

    if (!row) return { input, match: null, nutrition: null };

    const scale = recipeAmountGrams(amounts[index], input) / 100;
    const nutrition = {
      calories: row.calories === null ? null : row.calories * scale,
      sodiumMg: row.sodium_mg === null ? null : row.sodium_mg * scale,
      sugarG: row.sugar_g === null ? null : row.sugar_g * scale,
      fiberG: row.fiber_g === null ? null : row.fiber_g * scale,
      proteinG: row.protein_g === null ? null : row.protein_g * scale,
      fatG: row.fat_g === null ? null : row.fat_g * scale,
    };
    for (const key of Object.keys(totals)) totals[key] += nutrition[key] ?? 0;

    return { input, match: { fdcId: row.fdc_id, name: row.name }, nutrition };
  });

  return { ingredients, totals };
}

apiRouter.post('/food/recipe-nutrition', verifyAuth, (req, res) => {
  if (!foodDb) {
    res.status(503).send({ msg: 'Food database is not loaded on the server' });
    return;
  }

  if (!Array.isArray(req.body.ingredients)) {
    res.status(400).send({ msg: 'Ingredients must be an array of names' });
    return;
  }

  const names = req.body.ingredients.map((name) => typeof name === 'string' ? name.trim() : '');
  if (names.length === 0 || names.some((name) => !name)) {
    res.status(400).send({ msg: 'Add at least one non-empty ingredient name' });
    return;
  }

  const amounts = Array.isArray(req.body.amounts) ? req.body.amounts : Array(names.length).fill('');
  if (amounts.length !== names.length || amounts.some((amount) => typeof amount !== 'string')) {
    res.status(400).send({ msg: 'Ingredient amounts must match the ingredient lines' });
    return;
  }

  res.send(estimateRecipeNutrition(names, amounts));
});

apiRouter.get('/food/item', verifyAuth, (req, res) => {
  if (!foodDb) {
    res.status(503).send({ msg: 'Food database is not loaded on the server' });
    return;
  }
  if (req.query.upc !== undefined) {
    const upc = String(req.query.upc).trim();
    if (!/^\d{8,14}$/.test(upc)) {
      res.status(400).send({ msg: 'A UPC or EAN barcode with 8 to 14 digits is required' });
      return;
    }
    const paddedUpc = upc.padStart(14, '0');
    const row = foodDb.prepare(`
      SELECT * FROM foods
      WHERE upc IN (?, ?)
      ORDER BY CASE WHEN upc = ? THEN 0 ELSE 1 END
      LIMIT 1
    `).get(upc, paddedUpc, upc);
    if (!row) {
      res.status(404).send({ msg: 'No product found for that barcode' });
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

apiRouter.put('/households/:id', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 80) {
    res.status(400).send({ msg: 'Household name must be 1 to 80 characters' });
    return;
  }
  household.name = name;
  await DB.updateHousehold(household);
  res.send(household);
});

apiRouter.delete('/households/:id/membership', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  household.members = household.members.filter((email) => email !== req.user.email);
  if (household.members.length === 0) {
    await DB.deleteHouseholdUploads(household.id);
    await DB.deleteHousehold(household.id);
    res.send({ id: household.id, deleted: true });
    return;
  }

  for (const recipe of household.recipes || []) {
    for (const proposal of recipe.proposals || []) {
      if (proposal.status !== 'pending') continue;
      proposal.votes = (proposal.votes || []).filter((vote) => vote.email !== req.user.email);
      const votes = proposal.votes.filter((vote) => household.members.includes(vote.email));
      if (votes.length === household.members.length) {
        proposal.status = votes.filter((vote) => vote.approve).length > household.members.length / 2
          ? 'approved'
          : 'rejected';
        proposal.decidedAt = new Date().toISOString();
      }
    }
  }
  await DB.updateHousehold(household);
  res.send({ id: household.id, deleted: false });
});

// Find a household by id, but only if the user belongs to it
async function findMyHousehold(req) {
  const household = await DB.getHouseholdById(req.params.id);
  if (!household || !household.members.includes(req.user.email)) {
    return null;
  }
  return household;
}

apiRouter.get('/households/:id/alerts', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const alerts = (household.alerts || []).slice().reverse().map((alert) => ({
    id: alert.id,
    type: alert.type,
    actorEmail: alert.actorEmail,
    changes: alert.changes,
    createdAt: alert.createdAt,
    read: (alert.readBy || []).includes(req.user.email),
  }));
  res.send(alerts);
});

apiRouter.post('/households/:id/alerts/:alertId/read', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const alert = (household.alerts || []).find((item) => item.id === req.params.alertId);
  if (!alert) {
    res.status(404).send({ msg: 'Alert not found' });
    return;
  }
  alert.readBy = [...new Set([...(alert.readBy || []), req.user.email])];
  await DB.updateHousehold(household);
  res.send({ id: alert.id, read: true });
});

apiRouter.get('/my/photo', verifyAuth, async (req, res) => {
  const image = req.user.profilePhotoId ? await DB.getUpload(req.user.profilePhotoId) : null;
  res.send({ url: image ? `/api/uploads/${image.id}` : null });
});

apiRouter.post('/my/photo', verifyAuth, receiveImage, async (req, res) => {
  if (!req.file) {
    res.status(400).send({ msg: 'Choose an image to upload' });
    return;
  }
  const image = await storeImage(req.file, req.user.email);
  if (req.user.profilePhotoId) await DB.deleteUpload(req.user.profilePhotoId);
  req.user.profilePhotoId = image.id;
  await DB.updateUser(req.user);
  res.status(201).send({ url: `/api/uploads/${image.id}` });
});

apiRouter.delete('/my/photo', verifyAuth, async (req, res) => {
  if (req.user.profilePhotoId) await DB.deleteUpload(req.user.profilePhotoId);
  req.user.profilePhotoId = null;
  await DB.updateUser(req.user);
  res.status(204).end();
});

apiRouter.get('/uploads/:id', verifyAuth, async (req, res) => {
  const image = await DB.getUpload(req.params.id);
  if (!image) {
    res.status(404).send({ msg: 'Image not found' });
    return;
  }
  let permitted = image.ownerEmail === req.user.email;
  if (!permitted && image.householdId) {
    const household = await DB.getHouseholdById(image.householdId);
    permitted = Boolean(household && household.members.includes(req.user.email));
  }
  if (!permitted) {
    res.status(403).send({ msg: 'Not allowed to view this image' });
    return;
  }
  res.set('Content-Type', image.mimeType);
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Cache-Control', 'private, max-age=300');
  res.send(Buffer.from(image.data, 'base64'));
});

apiRouter.post('/households/:id/recipes/:recipeId/photo', verifyAuth, receiveImage, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const recipe = household.recipes.find((item) => item.id === req.params.recipeId);
  if (!recipe) {
    res.status(404).send({ msg: 'Recipe not found' });
    return;
  }
  if (!req.file) {
    res.status(400).send({ msg: 'Choose an image to upload' });
    return;
  }
  const image = await storeImage(req.file, req.user.email, household.id);
  const oldImageId = getUploadId(recipe.image);
  recipe.image = `/api/uploads/${image.id}`;
  if (oldImageId) await DB.deleteUpload(oldImageId);
  await DB.updateHousehold(household);
  res.status(201).send(recipe);
});

apiRouter.delete('/households/:id/recipes/:recipeId/photo', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const recipe = household.recipes.find((item) => item.id === req.params.recipeId);
  if (!recipe) {
    res.status(404).send({ msg: 'Recipe not found' });
    return;
  }
  const oldImageId = getUploadId(recipe.image);
  if (oldImageId) await DB.deleteUpload(oldImageId);
  recipe.image = null;
  await DB.updateHousehold(household);
  res.send(recipe);
});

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
    members.push({
      email,
      name: user?.name || email,
      allergens: user ? user.allergens : [],
    });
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
  const recipes = household.recipes.map((recipe) => {
    if (!foodDb || !Array.isArray(recipe.ingredients) || recipe.ingredients.length === 0) return recipe;
    const estimate = estimateRecipeNutrition(
      recipe.ingredients,
      Array.isArray(recipe.ingredientAmounts) ? recipe.ingredientAmounts : []
    );
    return {
      ...recipe,
      sodium: estimate.totals.sodiumMg,
      calories: estimate.totals.calories,
      nutritionDetails: {
        ...(recipe.nutritionDetails || {}),
        sugarG: estimate.totals.sugarG,
        fiberG: estimate.totals.fiberG,
        proteinG: estimate.totals.proteinG,
        fatG: estimate.totals.fatG,
      },
    };
  });
  res.send(recipes);
});

// Add a recipe to a household
apiRouter.post('/households/:id/recipes', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const forMemberEmail = typeof req.body.forMemberEmail === 'string' && req.body.forMemberEmail
    ? req.body.forMemberEmail
    : null;
  if (forMemberEmail && !household.members.includes(forMemberEmail)) {
    res.status(400).send({ msg: 'Choose a person who belongs to this household' });
    return;
  }
  if (!Array.isArray(req.body.ingredients) || req.body.ingredients.length === 0
    || req.body.ingredients.some((ingredient) => typeof ingredient !== 'string' || !ingredient.trim())) {
    res.status(400).send({ msg: 'Add at least one ingredient' });
    return;
  }
  const ingredientAmounts = Array.isArray(req.body.ingredientAmounts)
    ? req.body.ingredientAmounts
    : Array(req.body.ingredients.length).fill('');
  if (ingredientAmounts.length !== req.body.ingredients.length
    || ingredientAmounts.some((amount) => typeof amount !== 'string')) {
    res.status(400).send({ msg: 'Ingredient amounts must match the ingredient lines' });
    return;
  }
  const instructions = typeof req.body.instructions === 'string' ? req.body.instructions.trim() : '';
  const alternativeOfId = typeof req.body.alternativeOfId === 'string' ? req.body.alternativeOfId : '';
  const alternativeParent = alternativeOfId
    ? household.recipes.find((item) => item.id === alternativeOfId)
    : null;
  if (alternativeOfId && !alternativeParent) {
    res.status(404).send({ msg: 'The original recipe for this alternative was not found' });
    return;
  }
  const id = uuid.v4();
  const familyId = alternativeParent ? (alternativeParent.familyId || alternativeParent.id) : id;
  const versionLabel = alternativeParent && typeof req.body.versionLabel === 'string'
    ? req.body.versionLabel.trim().slice(0, 60)
    : 'Original';
  const recipe = {
    id,
    familyId,
    versionLabel: versionLabel || 'Alternative',
    name: req.body.name,
    createdBy: req.user.email,
    forMemberEmail,
    image: req.body.image || null,
    sodium: req.body.sodium || 0,
    calories: req.body.calories || 0,
    extraNutrition: req.body.extraNutrition || '',
    nutritionDetails: req.body.nutritionDetails || null,
    substitutes: Array.isArray(req.body.substitutes) ? req.body.substitutes : [],
    ingredientDecisions: Array.isArray(req.body.ingredientDecisions) ? req.body.ingredientDecisions : [],
    ingredientProducts: Array.isArray(req.body.ingredientProducts) ? req.body.ingredientProducts : [],
    ingredients: req.body.ingredients,
    ingredientAmounts,
    instructions,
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
  const recipe = household.recipes.find((item) => item.id === req.params.recipeId);
  const oldImageId = recipe ? getUploadId(recipe.image) : null;
  if (oldImageId) await DB.deleteUpload(oldImageId);
  household.recipes = household.recipes.filter((r) => r.id !== req.params.recipeId);
  await DB.updateHousehold(household);
  res.status(204).end();
});

// Update a recipe in a household
apiRouter.put('/households/:id/recipes/:recipeId', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }

  const recipe = household.recipes.find((r) => r.id === req.params.recipeId);
  if (!recipe) {
    res.status(404).send({ msg: 'Recipe not found' });
    return;
  }

  if (Object.prototype.hasOwnProperty.call(req.body, 'forMemberEmail')) {
    const forMemberEmail = typeof req.body.forMemberEmail === 'string' && req.body.forMemberEmail
      ? req.body.forMemberEmail
      : null;
    if (forMemberEmail && !household.members.includes(forMemberEmail)) {
      res.status(400).send({ msg: 'Choose a person who belongs to this household' });
      return;
    }
    recipe.forMemberEmail = forMemberEmail;
  }

  const previousIngredients = recipe.ingredients || [];
  const nextIngredients = Array.isArray(req.body.ingredients) ? req.body.ingredients : previousIngredients;
  const ingredientListChanged = previousIngredients.length !== nextIngredients.length
    || nextIngredients.some((ingredient, index) => ingredient !== previousIngredients[index]);
  const nextIngredientAmounts = Array.isArray(req.body.ingredientAmounts)
    ? req.body.ingredientAmounts
    : ingredientListChanged ? Array(nextIngredients.length).fill('') : (recipe.ingredientAmounts || Array(previousIngredients.length).fill(''));
  if (nextIngredientAmounts.length !== nextIngredients.length
    || nextIngredientAmounts.some((amount) => typeof amount !== 'string')) {
    res.status(400).send({ msg: 'Ingredient amounts must match the ingredient lines' });
    return;
  }
  recipe.name = req.body.name;
  recipe.ingredients = nextIngredients;
  recipe.ingredientAmounts = nextIngredientAmounts;
  if (typeof req.body.instructions === 'string') recipe.instructions = req.body.instructions.trim();
  recipe.sodium = req.body.sodium;
  recipe.calories = req.body.calories;
  recipe.extraNutrition = req.body.extraNutrition;
  recipe.nutritionDetails = req.body.nutritionDetails;
  if (Array.isArray(req.body.ingredientProducts)) {
    if (req.body.ingredientProducts.length !== nextIngredients.length) {
      res.status(400).send({ msg: 'Packaged product links must match the recipe ingredient lines' });
      return;
    }
    recipe.ingredientProducts = req.body.ingredientProducts;
  } else if (ingredientListChanged) {
    recipe.ingredientProducts = Array(nextIngredients.length).fill(null);
  }
  if (Array.isArray(req.body.ingredientDecisions)) {
    recipe.ingredientDecisions = req.body.ingredientDecisions;
  }
  if (Array.isArray(req.body.substitutes)) {
    recipe.substitutes = req.body.substitutes;
  }

  await DB.updateHousehold(household);
  res.send(recipe);
});

// Propose recipe ingredient changes for a household vote.
apiRouter.post('/households/:id/recipes/:recipeId/proposals', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const recipe = household.recipes.find((r) => r.id === req.params.recipeId);
  if (!recipe) {
    res.status(404).send({ msg: 'Recipe not found' });
    return;
  }
  const changes = req.body.changes;
  if (!Array.isArray(changes) || changes.length === 0) {
    res.status(400).send({ msg: 'Choose at least one recipe action to propose' });
    return;
  }
  if ((recipe.proposals || []).some((proposal) => ['pending', 'approved'].includes(proposal.status))) {
    res.status(409).send({ msg: 'This recipe already has an open proposal' });
    return;
  }
  const cleanChanges = [];
  const seenIndexes = new Set();
  for (const change of changes) {
    if (!Number.isInteger(change.index) || change.index < 0 || change.index >= recipe.ingredients.length
      || recipe.ingredients[change.index] !== change.ingredient
      || seenIndexes.has(change.index)
      || !['replace', 'omit', 'ignore'].includes(change.action)
      || (change.action === 'replace' && (typeof change.replacement !== 'string' || !change.replacement.trim() || change.replacement.trim().length > 120))) {
      res.status(400).send({ msg: 'One or more proposed ingredient actions are invalid or outdated' });
      return;
    }
    seenIndexes.add(change.index);
    cleanChanges.push({
      index: change.index,
      ingredient: change.ingredient,
      action: change.action,
      ...(change.action === 'replace' ? { replacement: change.replacement.trim() } : {}),
      ...(change.action === 'replace' && change.custom === true ? { custom: true } : {}),
    });
  }
  const proposal = {
    id: uuid.v4(),
    changes: cleanChanges,
    proposedBy: req.user.email,
    createdAt: new Date().toISOString(),
    status: 'pending',
    votes: [],
  };
  recipe.proposals = [...(recipe.proposals || []), proposal];
  await DB.updateHousehold(household);
  res.status(201).send({ recipe, proposal, memberCount: household.members.length });
});

// Household members cast one vote each. A proposal is decided after every
// current household member has voted; a strict majority approves it.
apiRouter.post('/households/:id/recipes/:recipeId/proposals/:proposalId/votes', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const recipe = household.recipes.find((r) => r.id === req.params.recipeId);
  if (!recipe) {
    res.status(404).send({ msg: 'Recipe not found' });
    return;
  }
  const proposal = (recipe.proposals || []).find((item) => item.id === req.params.proposalId);
  if (!proposal) {
    res.status(404).send({ msg: 'Proposal not found' });
    return;
  }
  if (proposal.status !== 'pending') {
    res.status(409).send({ msg: 'Voting is closed for this proposal' });
    return;
  }
  if (typeof req.body.approve !== 'boolean') {
    res.status(400).send({ msg: 'Vote must be approve or reject' });
    return;
  }
  proposal.votes = (proposal.votes || []).filter((vote) => vote.email !== req.user.email);
  proposal.votes.push({ email: req.user.email, approve: req.body.approve, votedAt: new Date().toISOString() });
  const eligible = household.members;
  const memberVotes = proposal.votes.filter((vote) => eligible.includes(vote.email));
  if (memberVotes.length === eligible.length) {
    proposal.status = memberVotes.filter((vote) => vote.approve).length > eligible.length / 2
      ? 'approved'
      : 'rejected';
    proposal.decidedAt = new Date().toISOString();
  }
  await DB.updateHousehold(household);
  res.send({ recipe, proposal, memberCount: eligible.length });
});

// Apply an approved proposal and save the nutrition totals calculated by the client.
apiRouter.post('/households/:id/recipes/:recipeId/proposals/:proposalId/apply', verifyAuth, async (req, res) => {
  const household = await findMyHousehold(req);
  if (!household) {
    res.status(403).send({ msg: 'Not a member of this household' });
    return;
  }
  const recipe = household.recipes.find((r) => r.id === req.params.recipeId);
  if (!recipe) {
    res.status(404).send({ msg: 'Recipe not found' });
    return;
  }
  const proposal = (recipe.proposals || []).find((item) => item.id === req.params.proposalId);
  if (!proposal) {
    res.status(404).send({ msg: 'Proposal not found' });
    return;
  }
  if (proposal.status !== 'approved') {
    res.status(409).send({ msg: 'Only an approved proposal can be applied' });
    return;
  }
  if (proposal.changes.some((change) => recipe.ingredients[change.index] !== change.ingredient)) {
    res.status(409).send({ msg: 'The recipe changed after this proposal was created. Start a new proposal.' });
    return;
  }
  const byIndex = new Map(proposal.changes.map((change) => [change.index, change]));
  const ingredients = recipe.ingredients.flatMap((ingredient, index) => {
    const change = byIndex.get(index);
    if (!change || change.action === 'ignore') return [ingredient];
    if (change.action === 'omit') return [];
    return [change.replacement];
  });
  const ingredientAmounts = recipe.ingredients.flatMap((_ingredient, index) => {
    const change = byIndex.get(index);
    if (!change || change.action === 'ignore' || change.action === 'replace') {
      return [recipe.ingredientAmounts?.[index] || ''];
    }
    return [];
  });
  const ingredientProducts = recipe.ingredients.flatMap((_ingredient, index) => {
    const change = byIndex.get(index);
    if (!change || change.action === 'ignore') return [recipe.ingredientProducts?.[index] || null];
    if (change.action === 'omit') return [];
    return [null];
  });
  if (ingredients.length === 0) {
    res.status(400).send({ msg: 'A recipe must keep at least one ingredient' });
    return;
  }
  const changesIngredientList = ingredients.length !== recipe.ingredients.length
    || ingredients.some((ingredient, index) => ingredient !== recipe.ingredients[index]);
  if (changesIngredientList) {
    const totals = req.body.totals;
    if (!totals || !Number.isFinite(totals.sodiumMg) || !Number.isFinite(totals.calories)) {
      res.status(400).send({ msg: 'Updated nutrition totals are required to apply ingredient changes' });
      return;
    }
    recipe.sodium = totals.sodiumMg;
    recipe.calories = totals.calories;
    recipe.nutritionDetails = {
      sugarG: Number.isFinite(totals.sugarG) ? totals.sugarG : null,
      fiberG: Number.isFinite(totals.fiberG) ? totals.fiberG : null,
      proteinG: Number.isFinite(totals.proteinG) ? totals.proteinG : null,
      fatG: Number.isFinite(totals.fatG) ? totals.fatG : null,
    };
  }
  const decisions = proposal.changes.map((change) => ({
    ingredient: change.ingredient,
    action: change.action,
    ...(change.replacement ? { replacement: change.replacement } : {}),
    reviewedAt: new Date().toISOString(),
    proposalId: proposal.id,
  }));
  recipe.ingredients = ingredients;
  recipe.ingredientAmounts = ingredientAmounts;
  recipe.ingredientProducts = ingredientProducts;
  recipe.ingredientDecisions = [
    ...(recipe.ingredientDecisions || []).filter((previous) =>
      !decisions.some((decision) => previous.ingredient === decision.ingredient)
    ),
    ...decisions,
  ];
  proposal.status = 'applied';
  proposal.appliedAt = new Date().toISOString();
  proposal.appliedBy = req.user.email;
  await DB.updateHousehold(household);
  res.send(recipe);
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

async function createUser(email, password, name = '') {
  const passwordHash = await bcrypt.hash(password, 10);

  const user = {
    email: email,
    name: typeof name === 'string' ? name.trim() : '',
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
const httpService = app.listen(port, () => {
  console.log(`Listening on port ${port}`);
});

peerProxy(httpService);
