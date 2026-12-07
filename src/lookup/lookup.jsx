import React, { useState, useEffect } from 'react';
import { brandedFoods, getIngredientFlags } from '../shared/ingredientKnowledge';


// Open Food Facts is occasionally flaky, so one retry is built in before
// we report it unavailable. On failure we also report WHY, so the message
// shown (and the browser console) says what actually went wrong.
async function fetchJson(url) {
  let problem = 'unknown error';
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) return { data: await res.json(), problem: '' };
      problem = `HTTP ${res.status}`;
    } catch (err) {
      clearTimeout(timer);
      problem = err.name === 'AbortError' ? 'request timed out' : `${err.name}: ${err.message}`;
    }
  }
  console.warn('Request failed:', problem, url);
  return { data: null, problem };
}


// E-numbers are the EU's numbering for food additives, grouped by
// job: the hundreds digit says what the chemical is for.
function additiveInfo(name) {
  const m = name.toLowerCase().match(/^e(\d{3,4})[a-z]?$/);
  if (!m) return null;
  const n = parseInt(m[1], 10);
  if (n >= 100 && n < 200) return 'colour';
  if (n >= 200 && n < 300) return 'preservative';
  if (n >= 300 && n < 400) return 'antioxidant / acidity regulator';
  if (n >= 400 && n < 500) return 'thickener / emulsifier / stabiliser';
  if (n >= 500 && n < 600) return 'acidity regulator / anti-caking agent';
  if (n >= 600 && n < 700) return 'flavour enhancer';
  if (n >= 900 && n < 1000) return 'sweetener / glazing agent';
  return 'food additive';
}

// Splits a USDA ingredient statement into individual ingredients.
// USDA statements are plain text (often all caps, sometimes starting
// with "INGREDIENTS:"), with sub-ingredients inside parentheses kept
// attached to their parent ingredient.
function splitIngredients(text) {
  const clean = (text || '').trim().replace(/^ingredients:\s*/i, '');

  const segments = [];
  let depth = 0;
  let current = '';
  for (const ch of clean) {
    if (ch === '(') depth++;
    if (ch === ')') depth = Math.max(0, depth - 1);
    if ((ch === ',' || ch === ';') && depth === 0) {
      segments.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  segments.push(current);

  return segments
    .map((s) => s.trim().replace(/\.$/, ''))
    .filter(Boolean);
}

function usdaToResult(item) {
  return {
    displayName: item.name,
    brand: item.brand,
    serving: item.serving,
    ingredients: splitIngredients(item.ingredients),
    traces: [],
    declares: [],
    ingredientIds: [],
    nutritionPerServing: {
      sodiumMg: item.nutrition.sodiumMg ?? 0,
      calories: item.nutrition.calories ?? 0,
      sugarG: item.nutrition.sugarG ?? 0,
      fiberG: item.nutrition.fiberG ?? 0,
      proteinG: item.nutrition.proteinG ?? 0,
      fatG: item.nutrition.fatG ?? 0,
    },
    nutritionBasis: item.nutritionBasis,
  };
}

function BottomTag({ name, flags }) {
  return (
    <span>
      {name}
      {flags.severe.length > 0 && (
        <> <span className="flagged">Severe allergy — {flags.severe.join(', ')}</span></>
      )}
      {flags.severe.length === 0 && flags.caution.length > 0 && (
        <> <span className="flagged-caution">Intolerance — {flags.caution.join(', ')}</span></>
      )}
      {flags.severe.length === 0 && flags.caution.length === 0 && flags.check.length > 0 && (
        <> <span className="check-source">May hide allergens — {flags.check.join(', ')}</span></>
      )}
    </span>
  );
}


export function Lookup({ userName }) {
  const [flagMembers, setFlagMembers] = useState([]);
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState('');
  const [photoName, setPhotoName] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [goals, setGoals] = useState([]);

  // Flag against the live household, same as the Dashboard: load my
  // first household's members and their profile allergens. If I have
  // no household yet, fall back to just my own allergens.
  useEffect(() => {
    async function loadMembers() {
      try {
        const meRes = await fetch('/api/user/me');
        const me = meRes.ok ? await meRes.json() : null;
        const toMember = (email, allergens) => ({
          name: me && email === me.email && userName ? userName : email,
          severe: allergens
            .filter((a) => a.level === 'Severe allergy')
            .map((a) => a.name.toLowerCase()),
          caution: allergens
            .filter((a) => a.level === 'Intolerance')
            .map((a) => a.name.toLowerCase()),
        });
        const res = await fetch('/api/households');
        if (!res.ok) return;
        const mine = await res.json();
        if (mine.length > 0) {
          const allergensRes = await fetch(`/api/households/${mine[0].id}/allergens`);
          if (allergensRes.ok) {
            const memberAllergens = await allergensRes.json();
            setFlagMembers(memberAllergens.map((m) => toMember(m.email, m.allergens)));
          }
        } else if (me) {
          const myRes = await fetch('/api/my/allergens');
          if (myRes.ok) setFlagMembers([toMember(me.email, await myRes.json())]);
        }
      } catch {
        // Service unreachable — no live flagging rather than a crash.
      }
    }
    loadMembers();
  }, []);

  useEffect(() => {
    async function loadGoals() {
      try {
        const res = await fetch('/api/my/goals');
        if (res.ok) setGoals(await res.json());
      } catch {
        // Service unreachable — nutrition shows without goal context.
      }
    }
    loadGoals();
  }, []);

  function findFood(text) {
    const key = text.trim().toLowerCase();
    if (brandedFoods[key]) return brandedFoods[key];
    return (
      Object.values(brandedFoods).find((food) => food.displayName.toLowerCase().includes(key)) || null
    );
  }

  async function handleSearch(e) {
  e.preventDefault();
  if (!query.trim()) return;

  // Local branded foods first: our curated entries answer instantly.
  const local = findFood(query);
  if (local) {
    setResult(local);
    setCandidates([]);
    setMessage('');
    return;
  }

  setIsSearching(true);
  setResult(null);
  setCandidates([]);
  setMessage('');

  const { data, problem } = await fetchJson(
    `/api/food/search?q=${encodeURIComponent(query.trim())}`
  );
  setIsSearching(false);

  if (!data) {
    setMessage(`Couldn't search the food database right now (${problem}).`);
    return;
  }
  if (!data.candidates || data.candidates.length === 0) {
    setMessage(`No matches for "${query}" in the food database.`);
    return;
  }
  setCandidates(data.candidates);
}

async function pickCandidate(id) {
  setIsSearching(true);
  setMessage('');
  const { data, problem } = await fetchJson(`/api/food/item?id=${id}`);
  setIsSearching(false);
  if (!data) {
    setMessage(`Couldn't load that food right now (${problem}).`);
    return;
  }
  const base = usdaToResult(data);
  setCandidates([]);
  setResult(base);
  // The taxonomy breakdown fills in when it returns — it never
  // blocks the result card itself.
  if (base.ingredients.length > 0) {
    const terms = [...new Set(flagMembers.flatMap((m) => [...m.severe, ...m.caution]))].join(',');
    const names = base.ingredients.map((n) => encodeURIComponent(n)).join('|');
    const { data: info } = await fetchJson(
      `/api/food/explain?names=${names}&terms=${encodeURIComponent(terms)}`
    );
    if (info) setResult({ ...base, ingredientInfo: info });
  }
}


  function handleScan(e) {
    e.preventDefault();
    if (!photoName) {
      setResult(null);
      setMessage('Choose a photo of the label first.');
      return;
    }

    // Mocked label scan: there is no real image reading yet. A short
    // artificial delay stands in for the real network/processing time a
    // future image-recognition API call will actually take.
    setIsScanning(true);
    setResult(null);
    setMessage('');

    setTimeout(() => {
      setResult(brandedFoods['taco bell crunchy taco']);
      setMessage(`Mock scan of ${photoName}: label read as Taco Bell Crunchy Taco.`);
      setIsScanning(false);
    }, 1200);
  }

  const allFlags = result
  ? result.ingredients.map((name) => {
      const info = result.ingredientInfo ? result.ingredientInfo[name] : null;
      const cleaned = info
        ? [...new Set(info.ancestors.map((a) => a.replace(/ and fat$/, '')))].filter(
            (a) => a.toLowerCase() !== name.toLowerCase()
          )
        : [];
      const ancestors = cleaned.filter(
        (a, idx) => !cleaned.slice(0, idx).some((b) => b.toLowerCase().includes(a.toLowerCase()))
      );
      const additive =
        additiveInfo(name) || ancestors.map((a) => additiveInfo(a)).find(Boolean) || null;
      return { name, info, ancestors, additive, flags: getIngredientFlags(name, { ...(info || {}), members: flagMembers }) };
    })
  : [];


  const severeNames = [...new Set(allFlags.flatMap((f) => f.flags.severe))];
  const cautionNames = [...new Set(allFlags.flatMap((f) => f.flags.caution))];
  const checkNames = [...new Set(allFlags.flatMap((f) => f.flags.check))];
  const traceFlags = result && result.traces
    ? result.traces.map((name) => ({ name, flags: getIngredientFlags(name, { members: flagMembers }) }))
    : [];
  const declareFlags = result && result.declares
    ? result.declares.map((name) => ({ name, flags: getIngredientFlags(name, { members: flagMembers}) }))
    : [];
  const colourRows = allFlags.filter((f) => f.additive === 'colour');
  const nutrition = result ? result.nutritionPerServing : null;
  const saltG = nutrition ? ((nutrition.sodiumMg * 2.5) / 1000).toFixed(2) : null;
  const sodiumGoal = goals.find((g) => g.nutrient === 'Sodium (mg)');
  const calorieGoal = goals.find((g) => g.nutrient === 'Calories (kcal)');
  const sugarGoal = goals.find((g) => g.nutrient === 'Sugar (g)');
  const fiberGoal = goals.find((g) => g.nutrient === 'Fiber (g)');
  const proteinGoal = goals.find((g) => g.nutrient === 'Protein (g)');
  const fatGoal = goals.find((g) => g.nutrient === 'Fat (g)');

  // " — 20% of JOJO's 2,000mg/day sodium limit", or '' when there
  // is no goal for that nutrient.
  function goalText(goal, value, unit) {
    if (!goal) return '';
    const pct = Math.round((value / Number(goal.amount)) * 100);
    const who = userName ? `${userName}'s` : 'your';
    const amount = Number(goal.amount).toLocaleString('en-US');
    const kind = goal.goalType === 'Maximum limit per day' ? 'limit' : 'goal';
    return ` — ${pct}% of ${who} ${amount}${unit} ${kind}`;
  }

  return (
    <main className="flex-1 max-w-3xl mx-auto w-full p-4 md:p-8 flex flex-col gap-6">
      <h2 className="text-xl md:text-2xl">Food Lookup</h2>
      <p className="italic">Search a packaged or restaurant food item, or snap a photo of its label if one isn't available.</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <section className="card flex flex-col gap-2">
          <h3 className="font-bold">Search by name</h3>
          <form className="flex flex-col gap-2" onSubmit={handleSearch}>
            <label htmlFor="food-search">Food or restaurant item</label>
            <input
              type="search"
              id="food-search"
              name="foodSearch"
              placeholder="e.g. Taco Bell Crunchy Taco"
              className="form-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" className="btn-primary self-start" disabled={isSearching}>
              {isSearching ? 'Searching…' : 'Search'}
            </button>
          </form>
        </section>

        <section className="card flex flex-col gap-2">
          <h3 className="font-bold">Scan a label</h3>
          <form className="flex flex-col gap-2" onSubmit={handleScan}>
            <label htmlFor="label-photo">Take or upload a photo of the packaging</label>
            <input
              type="file"
              id="label-photo"
              name="labelPhoto"
              accept="image/*"
              capture="environment"
              aria-describedby="label-photo-help"
              className="form-input"
              onChange={(e) => setPhotoName(e.target.files[0] ? e.target.files[0].name : '')}
            />
            <p id="label-photo-help" className="text-sm italic">For best results, use a clear, well-lit photo of the full ingredients label.</p>
            <button type="submit" className="btn-secondary self-start" disabled={isScanning}>
              {isScanning ? 'Scanning…' : 'Scan'}
            </button>
          </form>
        </section>
      </div>

      {message && <p className="card">{message}</p>}

      {candidates.length > 0 && (
        <section className="card flex flex-col gap-2">
          <h3 className="font-bold">Pick the exact product</h3>
          {candidates.map((c) => (
            <button
              key={c.id}
              type="button"
              className="btn-secondary self-start"
              onClick={() => pickCandidate(c.id)}
              disabled={isSearching}
            >
              {c.name}{c.brand ? ` — ${c.brand}` : ''}
            </button>
          ))}
        </section>
      )}

      {result && (
        <section className="card flex flex-col gap-3">
          <h3 className="font-bold">Result: {result.displayName} ({result.serving})</h3>
          <div className="table-wrapper">
            <table className="w-full border-collapse text-left">
              <caption className="text-left text-sm italic mb-2">Ingredient safety check for {result.displayName}</caption>
              <thead>
                <tr className="border-b border-[var(--navy)]/20">
                  <th scope="col" className="py-1">Ingredient</th>
                  <th scope="col" className="py-1">What it is</th>
                  <th scope="col" className="py-1">Allergen flag</th>
                </tr>
              </thead>
              <tbody>
                {allFlags.map(({ name, flags, ancestors, additive }) => (
                  <tr key={name} className="border-b border-[var(--navy)]/10">
                    <td className="py-1">{name}</td>
                    <td className="py-1">
                      {flags.entry
                        ? flags.entry.what
                        : additive && additive !== 'colour'
                          ? `Food additive — ${additive}`
                          : ancestors.length > 0
                            ? `Broader group: ${ancestors.slice(0, 2).join(' → ')}`
                            : '—'}
                      {flags.entry && flags.entry.partOf && <> &mdash; part of: {flags.entry.partOf.join(', ')}</>}
                      {flags.entry && flags.entry.contains && <> &mdash; contains: {flags.entry.contains.join(', ')}</>}
                    </td>
                    <td className="py-1">
                      {flags.severe.length > 0 ? (
                        <span className="flagged">Severe allergy &mdash; {flags.severe.join(', ')}</span>
                      ) : flags.caution.length > 0 ? (
                        <span className="flagged-caution">Intolerance &mdash; {flags.caution.join(', ')}</span>
                      ) : flags.check.length > 0 ? (
                        <span className="check-source">May hide allergens &mdash; {flags.check.join(', ')}</span>
                      ) : (
                        'None'
                      )}
                    </td>
                  </tr>
              ))}
              </tbody>
            </table>
          </div>

          {severeNames.length > 0 && <p>Not safe for: {severeNames.join(', ')} (severe allergy).</p>}
          {cautionNames.length > 0 && <p>Intolerance for: {cautionNames.join(', ')}. <span className="substitute">Suggested substitute: remove or swap the intolerance ingredients above.</span></p>}
          {severeNames.length === 0 && cautionNames.length === 0 && checkNames.length === 0 && (
            <p>No household flags for this food.</p>
          )}
          {declareFlags.length > 0 && (
            <p>
              Label declares:{' '}
              {declareFlags.map(({ name, flags }, i) => (
                <span key={name}>
                  {i > 0 && ', '}
                  <BottomTag name={name} flags={flags} />
                </span>
              ))}
            </p>
          )}
          {traceFlags.length > 0 && (
            <p>
              May contain (cross-contact):{' '}
              {traceFlags.map(({ name, flags }, i) => (
                <span key={name}>
                  {i > 0 && ', '}
                  <BottomTag name={name} flags={flags} />
                </span>
              ))}
            </p>
          )}
          {colourRows.length > 0 && (
            <p>
              Colours:{' '}
              {colourRows.map(({ name, flags }, i) => (
                <span key={name}>
                  {i > 0 && ', '}
                  <BottomTag name={name} flags={flags} />
                </span>
              ))}
            </p>
          )}

          <div className="mt-2 pt-2 border-t border-[var(--navy)]/10">
            <p className="font-bold text-sm">Nutrition (per {result.nutritionBasis === '100g' ? '100g' : result.serving})</p>
            <ul className="text-sm list-disc list-inside">
              <li>
                Sodium: <span className="flagged-caution">{nutrition.sodiumMg}mg</span> ({saltG}g salt){goalText(sodiumGoal, nutrition.sodiumMg, 'mg/day sodium')}
              </li>
              <li>
                Calories: <span className="flagged-caution">{nutrition.calories}</span>{goalText(calorieGoal, nutrition.calories, ' kcal/day')}
              </li>
              <li>Sugar: {nutrition.sugarG}g{goalText(sugarGoal, nutrition.sugarG, 'g/day sugar')}</li>
              <li>Fiber: {nutrition.fiberG}g{goalText(fiberGoal, nutrition.fiberG, 'g/day fiber')}</li>
              <li>Protein: {nutrition.proteinG}g{goalText(proteinGoal, nutrition.proteinG, 'g/day protein')}</li>
              <li>Fat: {nutrition.fatG}g{goalText(fatGoal, nutrition.fatG, 'g/day fat')}</li>
            </ul>
          </div>
        </section>
      )}
    </main>
  );
}