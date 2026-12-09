import React, { useState, useEffect, useRef } from 'react';
import { getIngredientFlags, splitCompositeIngredients } from '../shared/ingredientKnowledge';
import { HouseholdEvent, HouseholdNotifier } from '../shared/householdNotifier';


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

// Splits a product ingredient statement and adds nested sub-ingredients
// as their own rows so each component can be checked against profiles.
function splitIngredients(text) {
  return splitCompositeIngredients(text);
}

function usdaToResult(item) {
  return {
    productId: item.id,
    upc: item.upc || '',
    displayName: item.name,
    brand: item.brand,
    serving: item.serving,
    ingredientStatement: item.ingredients || '',
    ingredients: splitIngredients(item.ingredients),
    traces: [],
    declares: [],
    ingredientIds: [],
    nutrition: {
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

function BottomTag({ name, flags, crossContact = false }) {
  return (
    <span>
      {name}
      {flags.severe.length > 0 && (
        <> <span className="flagged">{crossContact ? 'Severe cross-contact risk' : 'Severe allergy'} — {flags.severe.join(', ')}</span></>
      )}
      {flags.severe.length === 0 && flags.mild.length > 0 && (
        <> <span className="flagged-caution">Mild allergy — {flags.mild.join(', ')}</span></>
      )}
      {flags.severe.length === 0 && flags.mild.length === 0 && flags.caution.length > 0 && (
        <> <span className="flagged-caution">{crossContact ? 'Cross-contact caution' : 'Intolerance'} — {flags.caution.join(', ')}</span></>
      )}
      {flags.severe.length === 0 && flags.mild.length === 0 && flags.caution.length === 0 && flags.check.length > 0 && (
        <> <span className="check-source">May hide allergens — {flags.check.join(', ')}</span></>
      )}
    </span>
  );
}

function DietaryBadges({ dietary }) {
  if (!dietary) return null;
  return (
    <>
      {dietary.mismatch.map((name) => (
        <span className="flagged-dietary" key={`mismatch-${name}`}>Doesn’t meet vegan preference — {name}</span>
      ))}
      {dietary.unknown.map((name) => (
        <span className="dietary-unknown" key={`unknown-${name}`}>Can’t confirm vegan preference — {name}</span>
      ))}
      {dietary.meets.map((name) => (
        <span className="dietary-meets" key={`meets-${name}`}>Meets vegan preference — {name}</span>
      ))}
    </>
  );
}

function ContainedIngredientList({ items }) {
  if (!items?.length) return null;
  return (
    <ul className="list-disc list-inside ml-4 text-sm">
      {items.map(({ name, possible, flags }, index) => (
        <li key={`${name}-${index}`}>
          {possible ? 'May contain' : 'Contains'} {name}
          {flags.severe.length > 0 && ` — ${possible ? 'severe cross-contact risk' : 'severe allergy'} (${flags.severe.join(', ')})`}
          {flags.mild.length > 0 && ` — mild allergy (${flags.mild.join(', ')})`}
          {flags.caution.length > 0 && ` — ${possible ? 'cross-contact caution' : 'intolerance'} (${flags.caution.join(', ')})`}
          {flags.check.length > 0 && ` — may hide allergens (${flags.check.join(', ')})`}
          <DietaryBadges dietary={flags.dietary} />
          <ContainedIngredientList items={flags.contained} />
        </li>
      ))}
    </ul>
  );
}


function formatNutritionAmount(value) {
  return Number.isFinite(value)
    ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
    : value;
}

export function Lookup({ userName }) {
  const [flagMembers, setFlagMembers] = useState([]);
  const [allergenLoadState, setAllergenLoadState] = useState('loading');
  const [query, setQuery] = useState('');
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [goals, setGoals] = useState([]);
  const [attachHousehold, setAttachHousehold] = useState(null);
  const [attachRecipes, setAttachRecipes] = useState([]);
  const [selectedRecipeId, setSelectedRecipeId] = useState('');
  const [selectedIngredientIndex, setSelectedIngredientIndex] = useState('');
  const [attachLoadState, setAttachLoadState] = useState('loading');
  const [attachBusy, setAttachBusy] = useState(false);
  const [attachMessage, setAttachMessage] = useState('');
  const [upc, setUpc] = useState('');
  const [isCameraOpen, setIsCameraOpen] = useState(false);
  const videoRef = useRef(null);
  const cameraStreamRef = useRef(null);
  const cameraFrameRef = useRef(null);

  useEffect(() => () => {
    if (cameraFrameRef.current) cancelAnimationFrame(cameraFrameRef.current);
    cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    let active = true;
    async function loadAttachRecipes() {
      try {
        const householdsRes = await fetch('/api/households');
        if (!householdsRes.ok) throw new Error(`Households could not be loaded (${householdsRes.status}).`);
        const mine = await householdsRes.json();
        const savedId = localStorage.getItem('selectedHouseholdId');
        const household = mine.find((item) => item.id === savedId) || mine[0] || null;
        if (!active) return;
        if (!household) {
          localStorage.removeItem('selectedHouseholdId');
          setAttachHousehold(null);
          setAttachRecipes([]);
          setAttachLoadState('empty');
          return;
        }
        localStorage.setItem('selectedHouseholdId', household.id);
        setAttachHousehold(household);
        const recipesRes = await fetch(`/api/households/${household.id}/recipes`);
        if (!recipesRes.ok) throw new Error(`Recipes could not be loaded (${recipesRes.status}).`);
        const recipes = await recipesRes.json();
        if (!active) return;
        setAttachRecipes(recipes);
        setSelectedRecipeId((current) => recipes.some((recipe) => recipe.id === current) ? current : recipes[0]?.id || '');
        setSelectedIngredientIndex('');
        setAttachLoadState('loaded');
      } catch (error) {
        console.error('Recipes for product linking could not be loaded:', error);
        if (active) setAttachLoadState('error');
      }
    }
    loadAttachRecipes();
    return () => { active = false; };
  }, []);

  // Flag against the live household, same as the Dashboard: load my
  // first household's members and their profile allergens. If I have
  // no household yet, fall back to just my own allergens. Refresh so a
  // household change alert is accompanied by current Lookup flags.
  useEffect(() => {
    let active = true;
    async function loadMembers() {
      try {
        const meRes = await fetch('/api/user/me');
        const me = meRes.ok ? await meRes.json() : null;
        const toMember = (email, allergens, mayContainLevel = 'Severe allergy', memberName = '') => ({
          name: me && email === me.email && userName ? userName : memberName || email,
          severe: allergens
            .filter((a) => a.level === 'Severe allergy')
            .map((a) => a.name.toLowerCase()),
          mild: allergens
            .filter((a) => a.level === 'Mild allergy')
            .map((a) => a.name.toLowerCase()),
          caution: allergens
            .filter((a) => a.level === 'Intolerance')
            .map((a) => a.name.toLowerCase()),
          mayContainLevel,
          preferences: allergens
            .filter((a) => a.level === 'Dietary preference')
            .map((a) => a.name.toLowerCase()),
        });
        const res = await fetch('/api/households');
        if (!res.ok) throw new Error(`Household request failed: HTTP ${res.status}`);
        const mine = await res.json();
        if (mine.length > 0) {
          const savedId = localStorage.getItem('selectedHouseholdId');
          const selected = mine.find((item) => item.id === savedId) || mine[0];
          localStorage.setItem('selectedHouseholdId', selected.id);
          const allergensRes = await fetch(`/api/households/${selected.id}/allergens`);
          if (!allergensRes.ok) throw new Error(`Household allergen request failed: HTTP ${allergensRes.status}`);
          const memberAllergens = await allergensRes.json();
          setFlagMembers(memberAllergens.map((m) => toMember(m.email, m.allergens, m.mayContainLevel, m.name)));
        } else if (me) {
          const [myRes, contactRes] = await Promise.all([
            fetch('/api/my/allergens'),
            fetch('/api/my/may-contain-level'),
          ]);
          if (!myRes.ok || !contactRes.ok) throw new Error('Profile safety settings could not be loaded.');
          const [myAllergens, contactData] = await Promise.all([myRes.json(), contactRes.json()]);
          setFlagMembers([toMember(me.email, myAllergens, contactData.level)]);
        } else {
          throw new Error('Could not identify the signed-in account');
        }
        if (!active) return;
        setAllergenLoadState('loaded');
      } catch (err) {
        console.warn('Could not load household allergen profiles:', err);
        if (active) setAllergenLoadState('error');
      }
    }
    loadMembers();
    const timer = window.setInterval(loadMembers, 12000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [userName]);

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

  async function handleSearch(e) {
  e.preventDefault();
  if (!query.trim()) return;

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

async function pickCandidate(candidate) {
  setIsSearching(true);
  setMessage('');
  const { data, problem } = await fetchJson(`/api/food/item?id=${encodeURIComponent(candidate.id)}`);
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

function stopCamera() {
  if (cameraFrameRef.current) cancelAnimationFrame(cameraFrameRef.current);
  cameraFrameRef.current = null;
  cameraStreamRef.current?.getTracks().forEach((track) => track.stop());
  cameraStreamRef.current = null;
  setIsCameraOpen(false);
}

async function handleUpcLookup(e, scannedValue) {
  e?.preventDefault();
  const value = String(scannedValue ?? upc).trim();
  if (!/^\d{8,14}$/.test(value)) {
    setMessage('Enter a barcode containing 8 to 14 digits.');
    return;
  }
  stopCamera();
  setIsSearching(true);
  setResult(null);
  setCandidates([]);
  setMessage('');
  const { data, problem } = await fetchJson(`/api/food/item?upc=${encodeURIComponent(value)}`);
  setIsSearching(false);
  if (!data) {
    setMessage(problem === 'HTTP 404'
      ? `No product was found for barcode ${value}.`
      : `Couldn't look up that barcode right now (${problem}).`);
    return;
  }
  const base = usdaToResult(data);
  setResult(base);
  const terms = [...new Set(flagMembers.flatMap((m) => [...m.severe, ...m.caution]))].join(',');
  const names = base.ingredients.map((name) => encodeURIComponent(name)).join('|');
  if (names) {
    const { data: info } = await fetchJson(
      `/api/food/explain?names=${names}&terms=${encodeURIComponent(terms)}`
    );
    if (info) setResult({ ...base, ingredientInfo: info });
  }
}

async function attachResultToRecipe(e) {
  e.preventDefault();
  const recipe = attachRecipes.find((item) => item.id === selectedRecipeId);
  const ingredientIndex = Number(selectedIngredientIndex);
  if (!attachHousehold || !recipe) {
    setAttachMessage('Choose a household recipe first.');
    return;
  }
  if (!Number.isInteger(ingredientIndex) || ingredientIndex < 0 || ingredientIndex >= recipe.ingredients.length) {
    setAttachMessage('Choose the recipe ingredient this package represents.');
    return;
  }
  if (!result?.ingredientStatement.trim() || result.ingredients.length === 0) {
    setAttachMessage('This food record has no ingredient label to attach for a safety check.');
    return;
  }

  const ingredientProducts = Array.from({ length: recipe.ingredients.length }, (_unused, index) =>
    recipe.ingredientProducts?.[index] || null
  );
  ingredientProducts[ingredientIndex] = {
    source: 'USDA Branded Foods database',
    productId: String(result.productId),
    name: result.displayName,
    brand: result.brand || '',
    upc: result.upc || '',
    serving: result.serving || '',
    ingredientStatement: result.ingredientStatement,
    ingredients: result.ingredients,
    ingredientInfo: result.ingredientInfo || {},
  };

  setAttachBusy(true);
  setAttachMessage('');
  try {
    const res = await fetch(`/api/households/${attachHousehold.id}/recipes/${recipe.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...recipe, ingredientProducts }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.msg || `Could not attach the product (server returned ${res.status}).`);
    setAttachRecipes((current) => current.map((item) => item.id === body.id ? body : item));
    setAttachMessage(`Attached ${result.displayName} to “${recipe.ingredients[ingredientIndex]}”. The Dashboard will check its package ingredients against household profiles.`);
    if (HouseholdNotifier.socket.readyState === WebSocket.OPEN) {
      HouseholdNotifier.broadcastEvent(userName || 'You', HouseholdEvent.RecipeUpdated, {
        householdId: attachHousehold.id,
        name: recipe.name,
      });
    }
  } catch (error) {
    console.error('Packaged product could not be attached to the recipe:', error);
    setAttachMessage(error.message || 'Could not attach this product. Please try again.');
  } finally {
    setAttachBusy(false);
  }
}

async function startCameraScan() {
  const Detector = window.BarcodeDetector;
  if (!Detector || !navigator.mediaDevices?.getUserMedia) {
    setMessage('Camera barcode scanning is not supported in this browser. Enter the barcode instead.');
    return;
  }
  try {
    const detector = new Detector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    });
    cameraStreamRef.current = stream;
    videoRef.current.srcObject = stream;
    await videoRef.current.play();
    setMessage('');
    setIsCameraOpen(true);

    const scanFrame = async () => {
      if (!cameraStreamRef.current || !videoRef.current) return;
      try {
        const codes = await detector.detect(videoRef.current);
        const value = codes.find((code) => code.rawValue)?.rawValue;
        if (value) {
          setUpc(value);
          handleUpcLookup(null, value);
          return;
        }
      } catch (err) {
        console.warn('Barcode detection failed:', err);
        setMessage('Could not read a barcode from the camera. Enter it manually or try again.');
        stopCamera();
        return;
      }
      cameraFrameRef.current = requestAnimationFrame(scanFrame);
    };
    cameraFrameRef.current = requestAnimationFrame(scanFrame);
  } catch (err) {
    console.warn('Camera access failed:', err);
    setMessage(`Could not open the camera (${err.name}: ${err.message}). You can enter the barcode instead.`);
    stopCamera();
  }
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
  const mildNames = [...new Set(allFlags.flatMap((f) => f.flags.mild))];
  const cautionNames = [...new Set(allFlags.flatMap((f) => f.flags.caution))];
  const checkNames = [...new Set(allFlags.flatMap((f) => f.flags.check))];
  const dietaryMismatchNames = [...new Set(allFlags.flatMap((f) => f.flags.dietary.mismatch))];
  const dietaryUnknownNames = [...new Set(allFlags.flatMap((f) => f.flags.dietary.unknown))];
  const hasProfileAllergens = flagMembers.some((member) => member.severe.length > 0 || member.mild.length > 0 || member.caution.length > 0);
  const traceFlags = result && result.traces
    ? result.traces.map((name) => ({ name, flags: getIngredientFlags(name, { members: flagMembers, crossContact: true }) }))
    : [];
  const declareFlags = result && result.declares
    ? result.declares.map((name) => ({ name, flags: getIngredientFlags(name, { members: flagMembers}) }))
    : [];
  const colourRows = allFlags.filter((f) => f.additive === 'colour');
  const nutrition = result ? result.nutrition : null;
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
      <p className="italic">Search packaged food by name or barcode.</p>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <section className="card flex flex-col gap-2">
          <h3 className="font-bold">Search by name</h3>
          <form className="flex flex-col gap-2" onSubmit={handleSearch}>
            <label htmlFor="food-search">Packaged food</label>
            <input
              type="search"
              id="food-search"
              name="foodSearch"
              placeholder="e.g. Oreo"
              className="form-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button type="submit" className="btn btn-primary self-start" disabled={isSearching}>
              {isSearching ? 'Searching…' : 'Search'}
            </button>
          </form>
        </section>

        <section className="card flex flex-col gap-2">
          <h3 className="font-bold">Barcode lookup</h3>
          <form className="flex flex-col gap-2" onSubmit={handleUpcLookup}>
            <label htmlFor="food-upc">UPC or EAN barcode</label>
            <input
              type="text"
              id="food-upc"
              name="foodUpc"
              inputMode="numeric"
              autoComplete="off"
              className="form-input"
              value={upc}
              onChange={(e) => setUpc(e.target.value)}
              aria-describedby="food-upc-help"
            />
            <p id="food-upc-help" className="text-sm italic">
              Enter the digits printed below a packaged food’s barcode (8 to 14 digits), or scan with your camera.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn btn-primary" disabled={isSearching}>
                Look up barcode
              </button>
              {isCameraOpen ? (
                <button type="button" className="btn btn-secondary" onClick={stopCamera}>
                  Stop camera
                </button>
              ) : (
                <button type="button" className="btn btn-secondary" onClick={startCameraScan}>
                  Scan with camera
                </button>
              )}
            </div>
          </form>
          <video
            ref={videoRef}
            className={isCameraOpen ? 'w-full max-h-64 rounded' : 'hidden'}
            aria-label="Camera view for scanning a product barcode"
            muted
            playsInline
          />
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
              className="btn btn-secondary self-start"
              onClick={() => pickCandidate(c)}
              disabled={isSearching}
            >
              {c.name}{c.brand ? ` — ${c.brand}` : ''}
            </button>
          ))}
        </section>
      )}

      {result && (
        <section className="card flex flex-col gap-3">
          <h3 className="font-bold">Result: {result.displayName}{result.serving ? ` (${result.serving})` : ''}</h3>
          <div className="table-wrapper">
            <table className="w-full border-collapse text-left">
              <caption className="text-left text-sm italic mb-2">Ingredient safety check for {result.displayName}</caption>
              <thead>
                <tr className="border-b border-[var(--navy)]/20">
                  <th scope="col" className="py-1">Ingredient</th>
                  <th scope="col" className="py-1">What it is</th>
                  <th scope="col" className="py-1">Allergen flag</th>
                  <th scope="col" className="py-1">Dietary preference</th>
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
                      {flags.entry && flags.entry.mayContain && <> &mdash; may contain: {flags.entry.mayContain.join(', ')}</>}
                      <ContainedIngredientList items={flags.contained} />
                    </td>
                    <td className="py-1">
                      {flags.severe.length > 0 ? (
                        <span className="flagged">Severe allergy &mdash; {flags.severe.join(', ')}</span>
                      ) : flags.mild.length > 0 ? (
                        <span className="flagged-caution">Mild allergy &mdash; {flags.mild.join(', ')}</span>
                      ) : flags.caution.length > 0 ? (
                        <span className="flagged-caution">Intolerance &mdash; {flags.caution.join(', ')}</span>
                      ) : flags.check.length > 0 ? (
                        <span className="check-source">May hide allergens &mdash; {flags.check.join(', ')}</span>
                      ) : (
                        allergenLoadState === 'loaded' && hasProfileAllergens ? 'None' : 'Not checked'
                      )}
                    </td>
                    <td className="py-1"><DietaryBadges dietary={flags.dietary} /></td>
                  </tr>
              ))}
              </tbody>
            </table>
          </div>

          {severeNames.length > 0 && <p>Not safe for: {severeNames.join(', ')} (severe allergy).</p>}
          {mildNames.length > 0 && <p>Contains ingredients flagged for mild allergy: {mildNames.join(', ')}.</p>}
          {cautionNames.length > 0 && <p>Intolerance for: {cautionNames.join(', ')}. <span className="substitute">Suggested substitute: remove or swap the intolerance ingredients above.</span></p>}
          {allergenLoadState === 'loaded' && hasProfileAllergens && severeNames.length === 0 && cautionNames.length === 0 && checkNames.length === 0 && dietaryMismatchNames.length === 0 && dietaryUnknownNames.length === 0 && (
            <p>No household allergy or dietary conflicts found in the listed ingredients.</p>
          )}
          {allergenLoadState === 'loaded' && !hasProfileAllergens && (
            <p role="status">No severe or mild allergies or intolerances are on the loaded household profiles yet. Dietary preferences are checked separately.</p>
          )}
          {allergenLoadState === 'loading' && <p role="status">Loading household allergens…</p>}
          {allergenLoadState === 'error' && (
            <p role="status">Household allergens could not be loaded. This food has not been checked against your profiles.</p>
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
                  <BottomTag name={name} flags={flags} crossContact />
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

          {nutrition && <div className="mt-2 pt-2 border-t border-[var(--navy)]/10">
            <p className="font-bold text-sm">Nutrition (per {result.nutritionBasis === '100g' ? '100g' : result.serving})</p>
            <ul className="text-sm list-disc list-outside pl-5">
              <li>
                Sodium: <span className="flagged-caution">{formatNutritionAmount(nutrition.sodiumMg)}mg</span> ({saltG}g salt){goalText(sodiumGoal, nutrition.sodiumMg, 'mg/day sodium')}
              </li>
              <li>
                Calories: <span className="flagged-caution">{formatNutritionAmount(nutrition.calories)}</span>{goalText(calorieGoal, nutrition.calories, ' kcal/day')}
              </li>
              <li>Sugar: {formatNutritionAmount(nutrition.sugarG)}g{goalText(sugarGoal, nutrition.sugarG, 'g/day sugar')}</li>
              <li>Fiber: {formatNutritionAmount(nutrition.fiberG)}g{goalText(fiberGoal, nutrition.fiberG, 'g/day fiber')}</li>
              <li>Protein: {formatNutritionAmount(nutrition.proteinG)}g{goalText(proteinGoal, nutrition.proteinG, 'g/day protein')}</li>
              <li>Fat: {formatNutritionAmount(nutrition.fatG)}g{goalText(fatGoal, nutrition.fatG, 'g/day fat')}</li>
            </ul>
          </div>}

          <section className="mt-2 pt-2 border-t border-[var(--navy)]/10 flex flex-col gap-2">
            <h4 className="font-bold">Attach this package to a dashboard recipe</h4>
            <p className="text-sm">
              Link this exact product to the generic recipe ingredient it represents. The Dashboard will check the package ingredient list against household profiles.
            </p>
            {!result.ingredientStatement.trim() || result.ingredients.length === 0 ? (
              <p role="status">This database record has no ingredient statement, so it cannot be attached for an ingredient safety check.</p>
            ) : attachLoadState === 'loading' ? (
              <p role="status">Loading household recipesâ€¦</p>
            ) : attachLoadState === 'error' ? (
              <p role="alert">Could not load recipes for this household. Refresh Lookup and try again.</p>
            ) : !attachHousehold ? (
              <p>Create or join a household in Profile before attaching a product to a recipe.</p>
            ) : attachRecipes.length === 0 ? (
              <p>Add a recipe to {attachHousehold.name} first, then return here to attach a product.</p>
            ) : (
              <form className="flex flex-col gap-2" onSubmit={attachResultToRecipe}>
                <p className="text-sm">Household: <strong>{attachHousehold.name}</strong></p>
                <div className="flex flex-col gap-1">
                  <label htmlFor="attach-recipe-select">Recipe</label>
                  <select
                    id="attach-recipe-select"
                    className="form-input"
                    value={selectedRecipeId}
                    onChange={(event) => {
                      setSelectedRecipeId(event.target.value);
                      setSelectedIngredientIndex('');
                    }}
                  >
                    {attachRecipes.map((recipe) => <option key={recipe.id} value={recipe.id}>{recipe.name}</option>)}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <label htmlFor="attach-ingredient-select">Recipe ingredient this package replaces</label>
                  <select
                    id="attach-ingredient-select"
                    className="form-input"
                    value={selectedIngredientIndex}
                    onChange={(event) => setSelectedIngredientIndex(event.target.value)}
                    required
                  >
                    <option value="">Choose an ingredient</option>
                    {(attachRecipes.find((recipe) => recipe.id === selectedRecipeId)?.ingredients || []).map((ingredient, index) => (
                      <option key={`${index}-${ingredient}`} value={index}>{ingredient}</option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="btn btn-primary self-start" disabled={attachBusy}>
                  {attachBusy ? 'Attachingâ€¦' : 'Attach package to recipe'}
                </button>
                {attachMessage && <p role="status">{attachMessage}</p>}
              </form>
            )}
          </section>
        </section>
      )}
    </main>
  );
}
