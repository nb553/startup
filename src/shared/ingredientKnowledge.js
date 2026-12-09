const fareMilkSubstitutions = 'https://www.foodallergy.org/sites/default/files/2025-10/Food%20Allergy%20Patient%20Toolkit%20and%20cover%20-%20English.pdf#page=15';
const niddkLactoseNutrition = 'https://www.niddk.nih.gov/health-information/digestive-diseases/lactose-intolerance/eating-diet-nutrition';
const niddkLactoseDifference = 'https://www.niddk.nih.gov/health-information/digestive-diseases/lactose-intolerance/definition-facts';
const milkSubstitutions = [
  {
    ingredient: 'lactose-free milk',
    label: 'Lactose-free milk (such as Lactaid)',
    requiresIntolerance: 'lactose',
    notForAllergy: 'dairy',
    unavailableMessage: 'Lactaid is still dairy milk; lactose-free milk may help with lactose intolerance, but it is not a substitute for a milk allergy.',
    allergySourceUrl: niddkLactoseDifference,
    sourceUrl: niddkLactoseNutrition,
  },
  { ingredient: 'oat milk', label: 'Oat milk', sourceUrl: fareMilkSubstitutions },
  { ingredient: 'soy milk', label: 'Soy milk', sourceUrl: fareMilkSubstitutions },
  { ingredient: 'almond milk', label: 'Almond milk', sourceUrl: fareMilkSubstitutions },
  { ingredient: 'rice milk', label: 'Rice milk', sourceUrl: fareMilkSubstitutions },
  { ingredient: 'coconut milk', label: 'Coconut milk', sourceUrl: fareMilkSubstitutions },
  { ingredient: 'cashew milk', label: 'Cashew milk', sourceUrl: fareMilkSubstitutions },
  { ingredient: 'hemp milk', label: 'Hemp milk', sourceUrl: fareMilkSubstitutions },
  { ingredient: 'pea milk', label: 'Pea milk', sourceUrl: fareMilkSubstitutions },
];

export const ingredientKnowledge = {
  "mama sita's menudo mix": {
    what: 'Filipino menudo seasoning mix',
    contains: ['paprika'],
    vegan: 'unknown',
  },
  'ground beef': {
    what: 'Cooked ground beef',
    vegan: 'mismatch',
  },
  onion: {
    what: 'Onion',
    vegan: 'meets',
  },
  garlic: {
    what: 'Garlic',
    vegan: 'meets',
  },
  carrots: {
    what: 'Carrots',
    vegan: 'meets',
  },
  peas: {
    what: 'Green peas',
    partOf: ['legumes'],
    vegan: 'meets',
  },
  pork: {
    what: 'Pork',
    vegan: 'mismatch',
    substitutions: [
      { ingredient: 'chicken', label: 'Chicken' },
      { ingredient: 'beef', label: 'Beef' },
      { ingredient: 'turkey', label: 'Turkey' },
    ],
  },
  'pork chop': {
    what: 'Pork chop',
    partOf: ['pork'],
    vegan: 'mismatch',
    substitutions: [
      { ingredient: 'chicken', label: 'Chicken' },
      { ingredient: 'beef', label: 'Beef' },
      { ingredient: 'turkey', label: 'Turkey' },
    ],
  },
  'pork chops': {
    what: 'Pork chops',
    partOf: ['pork'],
    vegan: 'mismatch',
    substitutions: [
      { ingredient: 'chicken', label: 'Chicken' },
      { ingredient: 'beef', label: 'Beef' },
      { ingredient: 'turkey', label: 'Turkey' },
    ],
  },
  beef: { what: 'Beef', vegan: 'mismatch' },
  turkey: { what: 'Turkey', vegan: 'mismatch' },
  'heavy cream': {
    what: 'Cream',
    partOf: ['dairy'],
    vegan: 'mismatch',
    contains: ['casein', 'whey'],
    substitutions: [
      { ingredient: 'coconut cream', label: 'Canned coconut milk or cream (for cooking)', sourceUrl: fareMilkSubstitutions },
      { ingredient: 'oat milk', label: 'Oat milk (for cooking)', sourceUrl: fareMilkSubstitutions },
    ],
  },
  'whole milk': {
    what: 'Cow milk',
    partOf: ['dairy', 'lactose'],
    vegan: 'mismatch',
    contains: ['casein', 'whey'],
    substitutions: milkSubstitutions,
  },
  milk: {
    what: 'Cow milk',
    partOf: ['dairy', 'lactose'],
    contains: ['casein', 'whey'],
    vegan: 'mismatch',
    substitutions: milkSubstitutions,
  },
  sugar: {
    what: 'Sugar',
  },
  'vanilla extract': {
    what: 'Flavoring made from vanilla beans in alcohol',
    partOf: ['legumes'],
  },
  flour: {
    what: 'Wheat flour',
    vegan: 'meets',
  },
  peanuts: {
    what: 'Peanuts',
    partOf: ['legumes'],
    vegan: 'meets',
  },
  'tree nuts': {
    what: 'Tree nuts such as almonds, walnuts, or cashews',
  },
  chicken: {
    what: 'Chicken',
    vegan: 'mismatch',
  },
  egg: {
    what: 'Chicken egg',
    substitutionNote: 'Duck, quail, and other bird eggs can cross-react with chicken egg. The app does not suggest them as automatic replacements for an egg allergy. Choose a recipe-specific egg-free option with an allergist and check its label.',
    substitutionSourceUrl: 'https://www.foodallergy.org/living-food-allergy/food-allergy-essentials/common-allergens/egg',
  },
  chocolate: {
    what: 'Chocolate / cacao',
    vegan: 'unknown',
  },
  cherries: {
    what: 'Cherries',
    vegan: 'meets',
  },
  paprika: {
    what: 'Spice made from dried red peppers',
    vegan: 'meets',
  },
  'bell peppers': {
    what: 'Bell peppers',
    vegan: 'meets',
  },
  'seasoned beef': { what: 'Beef with taco seasoning', vegan: 'mismatch' },
  'iceberg lettuce': { what: 'Lettuce', vegan: 'meets' },
  cheese: {
    what: 'Dairy cheese',
    partOf: ['dairy'],
    contains: ['casein', 'whey'],
    vegan: 'mismatch',
    substitutions: [
      { ingredient: 'lactose-free cheese', label: 'Lactose-free cheese', requiresIntolerance: 'lactose', sourceUrl: niddkLactoseNutrition },
      { label: 'Dairy-free or vegan cheese product', requiresProductLookup: true, sourceUrl: fareMilkSubstitutions },
    ],
  },
  'cheddar cheese': {
    what: 'Cheese',
    partOf: ['dairy'],
    contains: ['casein', 'whey'],
    vegan: 'mismatch',
    substitutions: [
      { ingredient: 'lactose-free cheese', label: 'Lactose-free cheese', requiresIntolerance: 'lactose', sourceUrl: niddkLactoseNutrition },
      { label: 'Dairy-free or vegan cheese product', requiresProductLookup: true, sourceUrl: fareMilkSubstitutions },
    ],
  },
  butter: {
    what: 'Dairy butter',
    partOf: ['dairy'],
    contains: ['casein', 'whey'],
    vegan: 'mismatch',
    substitutions: [
      { ingredient: 'soy butter', label: 'Soy butter', sourceUrl: fareMilkSubstitutions },
      { label: 'Milk-free margarine', requiresProductLookup: true, sourceUrl: fareMilkSubstitutions },
    ],
  },
  yogurt: {
    what: 'Dairy yogurt',
    partOf: ['dairy', 'lactose'],
    contains: ['casein', 'whey'],
    vegan: 'mismatch',
    substitutions: [
      { ingredient: 'oat yogurt', label: 'Oat yogurt', sourceUrl: fareMilkSubstitutions },
      { ingredient: 'soy yogurt', label: 'Soy yogurt', sourceUrl: fareMilkSubstitutions },
      { ingredient: 'coconut yogurt', label: 'Coconut yogurt', sourceUrl: fareMilkSubstitutions },
      { ingredient: 'almond yogurt', label: 'Almond yogurt', sourceUrl: fareMilkSubstitutions },
      { label: 'Other plant-based yogurt', requiresProductLookup: true, sourceUrl: fareMilkSubstitutions },
    ],
  },
  'cream cheese': {
    what: 'Dairy cheese spread',
    partOf: ['dairy', 'lactose'],
    contains: ['casein', 'whey'],
    vegan: 'mismatch',
    substitutions: [
      { label: 'Dairy-free cream cheese product', requiresProductLookup: true, sourceUrl: fareMilkSubstitutions },
    ],
  },
  'lactose-free cheese': {
    what: 'Dairy cheese with lactose removed or reduced',
    partOf: ['dairy'],
    contains: ['casein', 'whey'],
    vegan: 'mismatch',
  },
  'lactose-free milk': {
    what: 'Dairy milk with lactose removed or reduced',
    partOf: ['dairy'],
    contains: ['casein', 'whey'],
    vegan: 'mismatch',
  },
  'oat milk': { what: 'Plant-based milk alternative', partOf: ['oats'], vegan: 'meets' },
  'soy milk': { what: 'Plant-based milk alternative', partOf: ['soy'], vegan: 'meets' },
  'almond milk': { what: 'Plant-based milk alternative', partOf: ['tree nuts', 'almonds'], vegan: 'meets' },
  'rice milk': { what: 'Plant-based milk alternative', partOf: ['rice'], vegan: 'meets' },
  'coconut milk': { what: 'Plant-based milk alternative', partOf: ['coconut'], vegan: 'meets' },
  'cashew milk': { what: 'Plant-based milk alternative', partOf: ['tree nuts', 'cashews'], vegan: 'meets' },
  'hemp milk': { what: 'Plant-based milk alternative', partOf: ['hemp'], vegan: 'meets' },
  'pea milk': { what: 'Plant-based milk alternative', partOf: ['legumes', 'peas'], vegan: 'meets' },
  'coconut cream': { what: 'Plant-based cream alternative', partOf: ['coconut'], vegan: 'meets' },
  'soy butter': { what: 'Plant-based butter alternative', partOf: ['soy'], vegan: 'meets' },
  'oat yogurt': { what: 'Plant-based yogurt alternative', partOf: ['oats'], vegan: 'meets' },
  'soy yogurt': { what: 'Plant-based yogurt alternative', partOf: ['soy'], vegan: 'meets' },
  'coconut yogurt': { what: 'Plant-based yogurt alternative', partOf: ['coconut'], vegan: 'meets' },
  'almond yogurt': { what: 'Plant-based yogurt alternative', partOf: ['tree nuts', 'almonds'], vegan: 'meets' },
  'crunchy taco shell': { what: 'Fried corn tortilla shell', vegan: 'unknown' },
  'natural flavouring': {
    what: 'Flavoring taken from plant or animal source material (fruit, spice, herb, dairy, meat). The label does not say which source.',
  },
  'artificial flavouring': {
    what: 'Flavoring produced by chemical synthesis rather than taken from a natural source. The label does not say what it contains.',
  },
  'flavouring': {
    what: 'Added flavoring. The label does not say whether it is natural or artificial, or what it came from.',
  },
  'natural flavoring': {
    what: 'Flavoring taken from plant or animal source material (fruit, spice, herb, dairy, meat). The label does not say which source.',
  },
  'artificial flavoring': {
    what: 'Flavoring produced by chemical synthesis rather than taken from a natural source. The label does not say what it contains.',
  },
  'flavoring': {
    what: 'Added flavoring. The label does not say whether it is natural or artificial, or what it came from.',
  },
};

export function splitCompositeIngredients(text) {
  const clean = String(text || '').trim().replace(/^ingredients:\s*/i, '');
  const splitTopLevel = (value) => {
    const segments = [];
    const closing = [];
    let current = '';
    for (const ch of value) {
      if (ch === '(') closing.push(')');
      else if (ch === '[') closing.push(']');
      else if (ch === '{') closing.push('}');
      else if (ch === closing[closing.length - 1]) closing.pop();
      if ((ch === ',' || ch === ';') && closing.length === 0) {
        segments.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    segments.push(current);
    return segments.map((segment) => segment.trim().replace(/[.;]+$/, '')).filter(Boolean);
  };

  const output = [];
  const seen = new Set();
  const addStatement = (statement) => {
    for (const segment of splitTopLevel(statement)) {
      const key = segment.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        output.push(segment);
      }
      const groups = [];
      const stack = [];
      for (let index = 0; index < segment.length; index++) {
        const ch = segment[index];
        if (ch === '(' || ch === '[' || ch === '{') {
          stack.push({ close: ch === '(' ? ')' : ch === '[' ? ']' : '}', start: index + 1 });
        } else if (stack.length > 0 && ch === stack[stack.length - 1].close) {
          const group = stack.pop();
          groups.push(segment.slice(group.start, index));
        }
      }
      groups.forEach(addStatement);
    }
  };
  addStatement(clean);
  return output;
}

// Natasha's allergy terms, expanded to the words those allergens
// actually appear under in outside data. This is her household data
// defining its own terms — the same kind of declaration as the
// vanilla-extract partOf rule in the knowledge entries above.
const termExpansions = {
  legumes: ['soybeans', 'soybean', 'soya', 'soy'],
  chocolate: ['cocoa', 'cacao'],
};

const allergenAliases = {
  dairy: 'dairy',
  milk: 'dairy',
  'milk products': 'dairy',
  egg: 'egg',
  eggs: 'egg',
  peanut: 'peanuts',
  peanuts: 'peanuts',
  peenut: 'peanuts',
  peenuts: 'peanuts',
  'tree nut': 'tree nuts',
  'tree nuts': 'tree nuts',
  soybeans: 'soy',
  soybean: 'soy',
  soya: 'soy',
};

export function normalizeAllergenTerm(value) {
  const key = String(value || '')
    .toLowerCase()
    .trim()
    .replace(/^(allergy to|allergic to)\s+/, '')
    .replace(/\s+(allergy|intolerance|sensitivity)$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const canonical = allergenAliases[key] || key;
  return canonical.endsWith('s') && !canonical.endsWith('ss')
    ? canonical.slice(0, -1)
    : canonical;
}

// Label words that name an unspecified mixture. Anything could be
// hiding in them, so they check-flag every member with a severe
// allergy instead of passing silently.
const vagueTerms = [
  'vegetable oil', 'spice', 'spices', 'flavouring', 'flavoring',
  'flavours', 'flavors', 'natural flavouring', 'artificial flavouring',
  'natural flavoring', 'artificial flavoring', 'seasoning', 'seasonings',
];

export function getIngredientFlags(rawName, extra = {}) {
  return calculateIngredientFlags(rawName, extra, new Set());
}

function calculateIngredientFlags(rawName, extra, visited) {
  const key = rawName.trim().toLowerCase();
  let matchedKey = ingredientKnowledge[key] ? key : null;
  if (!matchedKey) {
    const candidates = Object.keys(ingredientKnowledge).filter(
      (k) => key.includes(k) || k.includes(key)
    );
    candidates.sort((a, b) => b.length - a.length);
    matchedKey = candidates[0] || null;
  }
  const entry = matchedKey ? ingredientKnowledge[matchedKey] : null;
  const members = extra.members || [];
  if (visited.has(key)) {
    return { key, entry, severe: [], mild: [], caution: [], check: [], dietary: { mismatch: [], unknown: [], meets: [] }, contained: [] };
  }
  const nextVisited = new Set(visited);
  nextVisited.add(key);

  const ancestors = (extra.ancestors || []).map((a) => a.toLowerCase());
  const strongKeys = [key, ...ancestors];
  if (matchedKey) strongKeys.push(matchedKey);
  if (entry) strongKeys.push(...(entry.partOf || []), ...(entry.contains || []));
  const texts = [key, ...ancestors];
  for (const member of members) {
    for (const term of [...member.severe, ...(member.mild || []), ...member.caution]) {
      const expanded = termExpansions[term] || [];
      if (
        texts.some((t) => t.includes(term) || term.includes(t)) ||
        expanded.some((w) => texts.some((t) => t.includes(w)))
      ) {
        strongKeys.push(term);
      }
    }
  }
  const hits = (list) => strongKeys.some((k) => list.some((t) => normalizeAllergenTerm(t) === normalizeAllergenTerm(k)));

  let severe = [];
  let mild = [];
  let caution = [];
  let check = [];
  if (entry && entry.match === 'check') {
    check = entry.checkFor || [];
  } else if (entry && entry.match === 'derived') {
    check = members
      .filter((m) => hits(m.severe) || hits(m.mild || []) || hits(m.caution))
      .map((m) => m.name);
  } else {
    severe = members.filter((m) => hits(m.severe)).map((m) => m.name);
    mild = members.filter((m) => hits(m.mild || [])).map((m) => m.name);
    caution = members.filter((m) => hits(m.caution)).map((m) => m.name);
  }

  if (extra.crossContact) {
    const matchedMembers = members.filter((member) =>
      severe.includes(member.name) || mild.includes(member.name) || caution.includes(member.name)
    );
    severe = matchedMembers
      .filter((member) => member.mayContainLevel !== 'Caution')
      .map((member) => member.name);
    mild = [];
    caution = matchedMembers
      .filter((member) => member.mayContainLevel === 'Caution')
      .map((member) => member.name);
  }

  const words = (s) =>
    s.toLowerCase().replace(/s\b/g, '').split(/[^a-z]+/).filter((w) => w.length >= 3);
  const looseMatch = (term) => {
    const termWords = words(term);
    return texts.some((k) => {
      const kWords = words(k);
      return termWords.some((w) => kWords.includes(w));
    });
  };
  const checkSet = new Set(check);
  const isVague = vagueTerms.some((v) => key === v || key.startsWith(v));
  for (const member of members) {
    if (severe.includes(member.name) || mild.includes(member.name) || caution.includes(member.name)) continue;
    const memberTerms = [...member.severe, ...(member.mild || []), ...member.caution];
    if (memberTerms.some((t) => looseMatch(t))) checkSet.add(member.name);
    if ((extra.hiddenTerms || []).some((t) => memberTerms.includes(t))) checkSet.add(member.name);
    if (isVague && (member.severe.length > 0 || (member.mild || []).length > 0)) checkSet.add(member.name);
  }

  const containedParts = [
    ...splitCompositeIngredients(rawName).slice(1).map((name) => ({ name, possible: false })),
    ...(entry?.contains || []).map((name) => ({ name, possible: false })),
    ...(entry?.mayContain || []).map((name) => ({ name, possible: true })),
  ];
  const uniqueContainedParts = [...new Map(containedParts.map((part) => [`${part.possible}:${part.name.toLowerCase()}`, part])).values()];
  const contained = uniqueContainedParts.map(({ name, possible }) => ({
    name,
    possible,
    flags: calculateIngredientFlags(name, {
      ...extra,
      crossContact: possible || extra.crossContact,
    }, nextVisited),
  }));

  const unionNames = (...lists) => [...new Set(lists.flat())];
  for (const child of contained) {
    const childFlags = child.flags;
    if (child.possible) {
      childFlags.severe.forEach((name) => checkSet.add(name));
      childFlags.mild.forEach((name) => checkSet.add(name));
      childFlags.caution.forEach((name) => checkSet.add(name));
      childFlags.check.forEach((name) => checkSet.add(name));
    } else {
      severe = unionNames(severe, childFlags.severe);
      mild = unionNames(mild, childFlags.mild);
      caution = unionNames(caution, childFlags.caution);
      childFlags.check.forEach((name) => checkSet.add(name));
    }
  }

  const dietary = { mismatch: [], unknown: [], meets: [] };
  const ancestorsForDiet = [...ancestors, ...(entry?.partOf || [])];
  for (const member of members) {
    for (const preference of member.preferences || []) {
      if (normalizeAllergenTerm(preference) !== 'vegan') continue;
      let status = entry?.vegan || classifyVegan(key, ancestorsForDiet);
      if (contained.length > 0 && !entry?.vegan) {
        const childStatus = (child) => {
          if (child.possible) return 'unknown';
          if (child.flags.dietary.mismatch.includes(member.name)) return 'mismatch';
          if (child.flags.dietary.unknown.includes(member.name)) return 'unknown';
          return 'meets';
        };
        const statuses = contained.map(childStatus);
        status = statuses.includes('mismatch')
          ? 'mismatch'
          : statuses.includes('unknown')
            ? 'unknown'
            : 'meets';
      }
      dietary[status].push(member.name);
    }
  }

  return { key, entry, severe, mild, caution, check: [...checkSet], dietary, contained };
}

const animalDerivedTerms = [
  'animal-derived', 'animal product', 'animal fat', 'dairy', 'milk', 'egg', 'meat',
  'beef', 'pork', 'poultry', 'chicken', 'fish', 'seafood', 'shellfish', 'whey',
  'casein', 'cheese', 'butter', 'cream', 'yogurt', 'kefir', 'ghee', 'gelatin',
  'collagen', 'albumen', 'honey', 'lard', 'tallow', 'bone broth', 'carmine', 'shellac',
];
const plantDerivedTerms = [
  'plant based', 'vegetable', 'fruit', 'grain', 'legume', 'soy', 'soya', 'tofu', 'rice',
  'oat', 'wheat', 'corn', 'cocoa', 'cacao', 'potato', 'onion', 'garlic', 'pea', 'bean',
  'lentil', 'pepper', 'spice', 'coconut', 'almond', 'cashew', 'peanut', 'tree nut', 'olive',
  'canola', 'sunflower', 'sesame', 'flax', 'hemp', 'chia', 'apple', 'cherry', 'carrot',
  'lettuce', 'paprika',
];

function classifyVegan(name, ancestors) {
  const normalize = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const texts = [name, ...ancestors].map(normalize);
  const hasTerm = (text, term) => {
    const normalizedTerm = normalize(term);
    const variants = [normalizedTerm, `${normalizedTerm}s`];
    if (normalizedTerm.endsWith('y')) variants.push(`${normalizedTerm.slice(0, -1)}ies`);
    return variants.some((variant) => ` ${text} `.includes(` ${variant} `));
  };
  const plantMilk = /\b(almond|oat|soy|soya|coconut|rice|cashew|hemp|pea) milk\b/;
  if (plantMilk.test(normalize(name))) return 'meets';
  if (texts.some((value) => animalDerivedTerms.some((term) => hasTerm(value, term)))) {
    return 'mismatch';
  }
  if (texts.some((value) => plantDerivedTerms.some((term) => hasTerm(value, term)))) return 'meets';
  return 'unknown';
}
