import React, { useState, useEffect } from 'react';
import { getIngredientFlags, calculateNutritionTotals } from '../shared/ingredientKnowledge';

// A recipe's nutrition: stored values win, anything missing is
// computed from its ingredient list. Nobody types fiber grams
// for a recipe by hand.
function recipeNutrition(r) {
  const computed = calculateNutritionTotals(r.ingredients).totals;
  const details = r.nutritionDetails || {};
  return {
    sodiumMg: r.sodium ?? computed.sodiumMg,
    calories: r.calories ?? computed.calories,
    sugarG: details.sugarG ?? computed.sugarG,
    fiberG: details.fiberG ?? computed.fiberG,
    proteinG: details.proteinG ?? computed.proteinG,
    fatG: details.fatG ?? computed.fatG,
  };
}

function RecipeCard({ recipe, members, goals, onDelete }) {
  const nutrition = recipeNutrition(recipe);

  function goalText(nutrient, value, unit) {
    const goal = (goals || []).find((g) => g.nutrient === nutrient);
    if (!goal) return '';
    const pct = Math.round((value / Number(goal.amount)) * 100);
    const amount = Number(goal.amount).toLocaleString('en-US');
    const kind = goal.goalType === 'Maximum limit per day' ? 'limit' : 'goal';
    return ` — ${pct}% of your ${amount}${unit}/day ${kind}`;
  }

  return (
    <article className="card flex flex-col gap-2">
      <h4 className="font-bold">{recipe.name}</h4>
      {recipe.image && <img src={recipe.image} alt={recipe.name} className="rounded w-full h-40 object-cover" />}
      <ul className="list-disc list-inside">
        {recipe.ingredients.map((name, i) => {
          const flags = getIngredientFlags(name, { members });
          const severeFor = flags.severe.join(', ');
          const cautionFor = flags.caution.join(', ');
          const checkFor = flags.check.join(', ');

          return (
            <li key={i}>
              {flags.severe.length > 0 ? (
                <span className="flagged">{name}</span>
              ) : flags.caution.length > 0 ? (
                <span className="flagged-caution">{name}</span>
              ) : flags.check.length > 0 ? (
                <span className="check-source">{name}</span>
              ) : (
                name
              )}
              {severeFor && <> &mdash; severe allergy ({severeFor})</>}
              {cautionFor && <> &mdash; intolerance ({cautionFor})</>}
              {checkFor && <> &mdash; may hide allergens ({checkFor})</>}
            </li>
          );
        })}
      </ul>
      {recipe.substitutes.map((text, i) => (
        <p key={i} className="substitute">{text}</p>
      ))}

      <div className="mt-2 pt-2 border-t border-[var(--navy)]/10">
        <p className="font-bold text-sm">Nutrition (per serving)</p>
        <ul className="text-sm list-disc list-inside">
          <li>
            Sodium: <span className="flagged-caution">{nutrition.sodiumMg}mg</span>{goalText('Sodium (mg)', nutrition.sodiumMg, 'mg')}
          </li>
          <li>Calories: {nutrition.calories}{goalText('Calories (kcal)', nutrition.calories, ' kcal')}</li>
          <li>Sugar: {nutrition.sugarG}g{goalText('Sugar (g)', nutrition.sugarG, 'g')}</li>
          <li>Fiber: {nutrition.fiberG}g{goalText('Fiber (g)', nutrition.fiberG, 'g')}</li>
          <li>Protein: {nutrition.proteinG}g{goalText('Protein (g)', nutrition.proteinG, 'g')}</li>
          <li>Fat: {nutrition.fatG}g{goalText('Fat (g)', nutrition.fatG, 'g')}</li>
          {recipe.extraNutrition && recipe.extraNutrition.includes('not yet in our nutrition database') && (
            <li>{recipe.extraNutrition}</li>
          )}
        </ul>
      </div>

      <button type="button" className="btn-secondary self-start" onClick={() => onDelete(recipe)}>
        Remove recipe
      </button>
    </article>
  );
}

export function Dashboard({ userName }) {
  const [recipes, setRecipes] = useState([]);
  const [household, setHousehold] = useState(null);
  const [flagMembers, setFlagMembers] = useState([]);
  const [goals, setGoals] = useState([]);
  const [recipeName, setRecipeName] = useState('');
  const [recipeIngredients, setRecipeIngredients] = useState('');
  const [activity, setActivity] = useState([]);

  // Recipes live on the service now: load my households and use
  // the first one's recipes and members.
  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/households');
        if (!res.ok) return;
        const mine = await res.json();
        if (mine.length === 0) return;
        setHousehold(mine[0]);
        const recipesRes = await fetch(`/api/households/${mine[0].id}/recipes`);
        if (recipesRes.ok) setRecipes(await recipesRes.json());
        const allergensRes = await fetch(`/api/households/${mine[0].id}/allergens`);
        if (allergensRes.ok) {
          const memberAllergens = await allergensRes.json();
          const meRes = await fetch('/api/user/me');
          const me = meRes.ok ? await meRes.json() : null;
          setFlagMembers(
            memberAllergens.map((m) => ({
              name: me && m.email === me.email && userName ? userName : m.email,
              severe: m.allergens
                .filter((a) => a.level === 'Severe allergy')
                .map((a) => a.name.toLowerCase()),
              caution: m.allergens
                .filter((a) => a.level === 'Intolerance')
                .map((a) => a.name.toLowerCase()),
            }))
          );
        }
      } catch {
        // Service unreachable — the board stays empty rather than crashing.
      }
    }
    load();
  }, []);

  useEffect(() => {
    async function loadGoals() {
      try {
        const res = await fetch('/api/my/goals');
        if (res.ok) setGoals(await res.json());
      } catch {
        // Service unreachable — the nutrition panel shows nothing fake.
      }
    }
    loadGoals();
  }, []);


  const [foodLog, setFoodLog] = useState([]);

  useEffect(() => {
    async function loadFoodLog() {
      try {
        const res = await fetch('/api/my/foodlog');
        if (res.ok) setFoodLog(await res.json());
      } catch {
        // Service unreachable — totals count recipes only.
      }
    }
    loadFoodLog();
  }, []);

  async function handleAddRecipe(e) {
    e.preventDefault();
    if (!recipeName.trim() || !recipeIngredients.trim() || !household) return;

    const lines = recipeIngredients
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const { totals, unknownCount } = calculateNutritionTotals(lines);

    const draft = {
      name: recipeName,
      image: null,
      sodium: totals.sodiumMg,
      calories: totals.calories,
      extraNutrition:
        unknownCount > 0 ? `${unknownCount} ingredient(s) not yet in our nutrition database` : '',
      nutritionDetails: { sugarG: totals.sugarG, fiberG: totals.fiberG, proteinG: totals.proteinG, fatG: totals.fatG },
      substitutes: [],
      ingredients: lines,
    };

    try {
      const res = await fetch(`/api/households/${household.id}/recipes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      if (res.ok) {
        const saved = await res.json();
        setRecipes((prev) => [...prev, saved]);
      }
    } catch {
      // Service unreachable — the recipe isn't added.
    }
    setActivity((prev) => [{ who: userName || 'You', text: `added a new recipe: ${recipeName}.` }, ...prev].slice(0, 6));
    setRecipeName('');
    setRecipeIngredients('');
  }

  async function handleDeleteRecipe(recipe) {
    if (!household) return;
    try {
      const res = await fetch(`/api/households/${household.id}/recipes/${recipe.id}`, { method: 'DELETE' });
      if (res.ok) {
        setRecipes((prev) => prev.filter((r) => r.id !== recipe.id));
        setActivity((prev) => [{ who: userName || 'You', text: `removed the recipe: ${recipe.name}.` }, ...prev].slice(0, 6));
      }
    } catch {
      // Service unreachable — the recipe stays.
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const allNutrition = [
    ...recipes.map((r) => recipeNutrition(r)),
    ...foodLog.filter((f) => f.date === today).map((f) => f.nutrition),
  ];
  const sum = (key) => allNutrition.reduce((s, n) => s + (n[key] || 0), 0);
  const nutrientTotals = [
    { nutrient: 'Sodium (mg)', label: 'Sodium', unit: 'mg', total: sum('sodiumMg') },
    { nutrient: 'Calories (kcal)', label: 'Calories', unit: ' kcal', total: sum('calories') },
    { nutrient: 'Sugar (g)', label: 'Sugar', unit: 'g', total: sum('sugarG') },
    { nutrient: 'Fiber (g)', label: 'Fiber', unit: 'g', total: sum('fiberG') },
    { nutrient: 'Protein (g)', label: 'Protein', unit: 'g', total: sum('proteinG') },
    { nutrient: 'Fat (g)', label: 'Fat', unit: 'g', total: sum('fatG') },
  ];
  const goalRows = nutrientTotals
    .map((n) => ({ ...n, goal: goals.find((g) => g.nutrient === n.nutrient) }))
    .filter((n) => n.goal);
  const fmt = (n) => Number(n.toFixed(1)).toLocaleString('en-US');

  return (
    <main className="flex-1 max-w-5xl mx-auto w-full p-4 md:p-8 flex flex-col gap-8">
      <div>
        <h2 className="text-xl md:text-2xl">Household Dashboard</h2>
        <p className="italic">Household: <span id="household-name">{household ? household.name : 'None yet — create or join one in your Profile'}</span></p>
      </div>

      <section className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">Recipes</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {recipes.map((recipe) => (
            <RecipeCard key={recipe.id} recipe={recipe} members={flagMembers} goals={goals} onDelete={handleDeleteRecipe} />
          ))}

          <article className="card flex flex-col gap-3">
            <h4 className="font-bold">Add a new recipe</h4>
            <form className="flex flex-col gap-2" onSubmit={handleAddRecipe}>
              <div className="flex flex-col gap-1">
                <label htmlFor="recipe-name">Recipe name</label>
                <input
                  type="text"
                  id="recipe-name"
                  name="recipeName"
                  placeholder="e.g. Tacos"
                  className="form-input"
                  value={recipeName}
                  onChange={(e) => setRecipeName(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="recipe-ingredients">Ingredients</label>
                <textarea
                  id="recipe-ingredients"
                  name="recipeIngredients"
                  placeholder="One ingredient per line, e.g.&#10;Carrots&#10;Whole milk&#10;Chicken"
                  required
                  className="form-input"
                  value={recipeIngredients}
                  onChange={(e) => setRecipeIngredients(e.target.value)}
                ></textarea>
              </div>
              <button type="submit" className="btn-primary self-start">Check for allergens</button>
            </form>
          </article>
        </div>
      </section>

      <section className="card flex flex-col gap-4">
        <h3 className="text-lg font-bold">Today's Nutrition{userName ? ` — ${userName}` : ''}</h3>
        {goalRows.length === 0 ? (
          <p className="substitute">Set nutrition goals in your Profile and this panel will track your progress toward them.</p>
        ) : (
          goalRows.map((row) => {
            const amount = Number(row.goal.amount);
            const remaining = Math.max(amount - row.total, 0);
            const over = Math.max(row.total - amount, 0);
            const pct = amount > 0 ? Math.min(100, Math.round((row.total / amount) * 100)) : 0;
            const isLimit = row.goal.goalType === 'Maximum limit per day';
            return (
              <div key={row.nutrient} className="flex flex-col gap-1">
                <p>
                  {row.label}: <span className="flagged-caution">{fmt(row.total)}{row.unit}</span> of your {fmt(amount)}{row.unit}/day {isLimit ? 'limit' : 'goal'}
                </p>
                <div className="w-full rounded" style={{ backgroundColor: 'rgba(20, 33, 61, 0.15)' }}>
                  <div
                    className="h-4 rounded"
                    style={{ width: `${pct}%`, backgroundColor: isLimit && over > 0 ? '#ff6b6b' : '#2ec4b6' }}
                  ></div>
                </div>
                <p className="substitute">
                  {isLimit
                    ? over > 0
                      ? `${fmt(over)}${row.unit} over today's limit.`
                      : `${fmt(remaining)}${row.unit} left under today's limit.`
                    : remaining > 0
                      ? `Still needs ${fmt(remaining)}${row.unit} more today to meet the goal.`
                      : 'Goal met for today.'}
                </p>
              </div>
            );
          })
        )}
      </section>

      <aside className="activity-feed p-4">
        <h3 className="text-lg font-bold mb-2">Household Activity</h3>
        {activity.length === 0 ? (
          <p className="italic">Nothing yet — adding a recipe shows up here.</p>
        ) : (
          <ul className="list-disc list-inside">
            {activity.map((item, i) => (
              <li key={i}>
                {item.who} {item.text}
              </li>
            ))}
          </ul>
        )}
      </aside>
    </main>
  );
}