import React, { useState, useEffect } from 'react';

export function Profile({ userName }) {
  const displayName = userName || 'Natasha Burkart';
  const [email, setEmail] = useState(() => localStorage.getItem('userEmail') || '');

  useEffect(() => {
    setEmail(localStorage.getItem('userEmail') || '');
  }, []);
  const [allergens, setAllergens] = useState([]);
  const [allergensLoaded, setAllergensLoaded] = useState(false);

  useEffect(() => {
    fetch('/api/my/allergens')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        setAllergens(data);
        setAllergensLoaded(true);
      })
      .catch(() => setAllergensLoaded(true));
  }, []);

  const [newAllergen, setNewAllergen] = useState('');
  const [newLevel, setNewLevel] = useState('Severe allergy');

  const [goals, setGoals] = useState([]);
  const [goalsLoaded, setGoalsLoaded] = useState(false);

  useEffect(() => {
    fetch('/api/my/goals')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        setGoals(data);
        setGoalsLoaded(true);
      })
      .catch(() => setGoalsLoaded(true));
  }, []);


  const [nutrient, setNutrient] = useState('Sodium (mg)');
  const [goalType, setGoalType] = useState('Maximum limit per day');
  const [goalAmount, setGoalAmount] = useState('');

  const [households, setHouseholds] = useState([]);

  useEffect(() => {
    fetch('/api/households')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => setHouseholds(data))
      .catch(() => { });
  }, []);

  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [joinMessage, setJoinMessage] = useState('');

  useEffect(() => {
    if (!allergensLoaded) return;
    fetch('/api/my/allergens', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(allergens),
    }).catch(() => { });
  }, [allergens, allergensLoaded]);


  useEffect(() => {
    if (!goalsLoaded) return;
    fetch('/api/my/goals', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(goals),
    }).catch(() => { });
  }, [goals, goalsLoaded]);


  const [foodLog, setFoodLog] = useState([]);
  const [foodLogLoaded, setFoodLogLoaded] = useState(false);

  useEffect(() => {
    fetch('/api/my/foodlog')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        setFoodLog(data);
        setFoodLogLoaded(true);
      })
      .catch(() => setFoodLogLoaded(true));
  }, []);

  useEffect(() => {
    if (!foodLogLoaded) return;
    fetch('/api/my/foodlog', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(foodLog),
    }).catch(() => { });
  }, [foodLog, foodLogLoaded]);

  const [foodName, setFoodName] = useState('');
  const [foodCalories, setFoodCalories] = useState('');
  const [foodSodium, setFoodSodium] = useState('');
  const [foodSugar, setFoodSugar] = useState('');
  const [foodFiber, setFoodFiber] = useState('');
  const [foodProtein, setFoodProtein] = useState('');
  const [foodFat, setFoodFat] = useState('');

  function handleAddFood(e) {
    e.preventDefault();
    if (!foodName.trim()) return;
    setFoodLog((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        name: foodName.trim(),
        date: new Date().toISOString().slice(0, 10),
        nutrition: {
          calories: Number(foodCalories) || 0,
          sodiumMg: Number(foodSodium) || 0,
          sugarG: Number(foodSugar) || 0,
          fiberG: Number(foodFiber) || 0,
          proteinG: Number(foodProtein) || 0,
          fatG: Number(foodFat) || 0,
        },
      },
    ]);
    setFoodName('');
    setFoodCalories('');
    setFoodSodium('');
    setFoodSugar('');
    setFoodFiber('');
    setFoodProtein('');
    setFoodFat('');
  }

  function handleRemoveFood(id) {
    setFoodLog((prev) => prev.filter((f) => f.id !== id));
  }

  useEffect(() => {
    localStorage.setItem('households', JSON.stringify(households));
  }, [households]);

  function handleAddAllergen(e) {
    e.preventDefault();
    if (!newAllergen.trim()) return;
    setAllergens((prev) => [...prev, { id: crypto.randomUUID(), name: newAllergen.trim(), level: newLevel }]);
    setNewAllergen('');
    setNewLevel('Severe allergy');
  }

  function handleRemoveAllergen(id) {
    setAllergens((prev) => prev.filter((a) => a.id !== id));
  }

  function handleAddGoal(e) {
    e.preventDefault();
    if (!goalAmount) return;
    setGoals((prev) => [...prev, { nutrient, goalType, amount: goalAmount }]);
    setGoalAmount('');
  }

  async function handleCreateHousehold(e) {
    e.preventDefault();
    if (!newHouseholdName.trim()) return;
    const res = await fetch('/api/households', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newHouseholdName.trim() }),
    });
    if (res.ok) {
      const created = await res.json();
      setHouseholds((prev) => [...prev, created]);
    }
    setNewHouseholdName('');
  }

  async function handleJoinHousehold(e) {
    e.preventDefault();
    if (!joinCode.trim()) return;
    const res = await fetch('/api/households/join', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: joinCode.trim() }),
    });
    if (res.ok) {
      const joined = await res.json();
      setHouseholds((prev) => [...prev, joined]);
      setJoinMessage(`Joined ${joined.name}.`);
    } else {
      setJoinMessage('No household found for that code.');
    }
    setJoinCode('');
  }


  return (
    <main className="flex-1 max-w-4xl mx-auto w-full p-4 md:p-8 flex flex-col gap-8">
      <h2 className="text-xl md:text-2xl">My Profile</h2>

      <section className="card flex flex-col sm:flex-row gap-4 items-start">
        <img src="/profile.png" alt="Natasha Burkart's profile picture" className="rounded-full w-28 h-28 object-cover" />
        <div className="flex-1 flex flex-col gap-2">
          <h3 className="text-lg font-bold">{displayName}</h3>
          {email && <p>{email}</p>}


          <h4 className="font-bold">Allergens &amp; Restrictions</h4>
          <ul className="list-disc list-inside">
            {allergens.map((a) => (
              <li key={a.id}>
                {a.level === 'Severe allergy' ? (
                  <span className="flagged">{a.name}</span>
                ) : a.level === 'Intolerance' ? (
                  <span className="flagged-caution">{a.name}</span>
                ) : (
                  a.name
                )}{' '}
                &mdash; {a.level.toLowerCase()}{' '}
                <button
                  type="button"
                  onClick={() => handleRemoveAllergen(a.id)}
                  className="underline bg-transparent border-0 p-0 cursor-pointer text-sm"
                >
                  (remove)
                </button>
              </li>
            ))}
          </ul>

          <form className="flex flex-col gap-2 max-w-sm" onSubmit={handleAddAllergen}>
            <fieldset className="border border-[var(--navy)]/20 rounded p-3 flex flex-col gap-2">
              <legend className="px-1 font-bold">Add an allergen or restriction</legend>
              <div className="flex flex-col gap-1">
                <label htmlFor="new-allergen">Add allergen or restriction</label>
                <input
                  type="text"
                  id="new-allergen"
                  name="newAllergen"
                  placeholder="e.g. Dairy"
                  className="form-input"
                  value={newAllergen}
                  onChange={(e) => setNewAllergen(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="severity">Severity</label>
                <select
                  id="severity"
                  name="severity"
                  className="form-input"
                  value={newLevel}
                  onChange={(e) => setNewLevel(e.target.value)}
                >
                  <option>Severe allergy</option>
                  <option>Intolerance</option>
                  <option>Dietary preference</option>
                </select>
              </div>
            </fieldset>
            <button type="submit" className="btn-primary self-start">Save</button>
          </form>
        </div>
      </section>

      <section className="card flex flex-col gap-4 max-w-md">
        <h3 className="text-lg font-bold">Nutrition Goals</h3>
        {goals.length > 0 && (
          <ul className="list-disc list-inside">
            {goals.map((g, i) => (
              <li key={i}>
                {g.nutrient} &mdash; {g.goalType.toLowerCase()}: {g.amount}
              </li>
            ))}
          </ul>
        )}
        <form className="flex flex-col gap-2" onSubmit={handleAddGoal}>
          <fieldset className="border border-[var(--navy)]/20 rounded p-3 flex flex-col gap-2">
            <legend className="px-1 font-bold">Add a nutrition goal</legend>
            <div className="flex flex-col gap-1">
              <label htmlFor="nutrient">Nutrient</label>
              <select
                id="nutrient"
                name="nutrient"
                className="form-input"
                value={nutrient}
                onChange={(e) => setNutrient(e.target.value)}
              >
                <option>Sodium (mg)</option>
                <option>Calories (kcal)</option>
                <option>Protein (g)</option>
                <option>Sugar (g)</option>
                <option>Fiber (g)</option>
                <option>Fat (g)</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="goal-type">Goal type</label>
              <select
                id="goal-type"
                name="goalType"
                className="form-input"
                value={goalType}
                onChange={(e) => setGoalType(e.target.value)}
              >
                <option>Minimum needed per day</option>
                <option>Maximum limit per day</option>
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="goal-amount">Amount</label>
              <input
                type="number"
                id="goal-amount"
                name="goalAmount"
                placeholder="e.g. 2400"
                required
                className="form-input"
                value={goalAmount}
                onChange={(e) => setGoalAmount(e.target.value)}
              />
            </div>
          </fieldset>
          <button type="submit" className="btn-secondary self-start">Save Goal</button>
        </form>
      </section>

      <section className="card flex flex-col gap-4 max-w-md">
        <h3 className="text-lg font-bold">Food Log</h3>
        {foodLog.length > 0 && (
          <ul className="list-disc list-inside">
            {foodLog.map((f) => (
              <li key={f.id}>
                {f.name} ({f.date}) &mdash; {f.nutrition.calories} kcal, {f.nutrition.sodiumMg}mg sodium, {f.nutrition.sugarG}g sugar, {f.nutrition.fiberG}g fiber, {f.nutrition.proteinG}g protein, {f.nutrition.fatG}g fat{' '}
                <button
                  type="button"
                  onClick={() => handleRemoveFood(f.id)}
                  className="underline bg-transparent border-0 p-0 cursor-pointer text-sm"
                >
                  (remove)
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="flex flex-col gap-2" onSubmit={handleAddFood}>
          <fieldset className="border border-[var(--navy)]/20 rounded p-3 flex flex-col gap-2">
            <legend className="px-1 font-bold">Log a food you ate</legend>
            <div className="flex flex-col gap-1">
              <label htmlFor="food-name">Food</label>
              <input
                type="text"
                id="food-name"
                name="foodName"
                placeholder="e.g. Greek yogurt cup"
                className="form-input"
                value={foodName}
                onChange={(e) => setFoodName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="food-calories">Calories (kcal)</label>
              <input type="number" id="food-calories" name="foodCalories" className="form-input" value={foodCalories} onChange={(e) => setFoodCalories(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="food-sodium">Sodium (mg)</label>
              <input type="number" id="food-sodium" name="foodSodium" className="form-input" value={foodSodium} onChange={(e) => setFoodSodium(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="food-sugar">Sugar (g)</label>
              <input type="number" id="food-sugar" name="foodSugar" className="form-input" value={foodSugar} onChange={(e) => setFoodSugar(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="food-fiber">Fiber (g)</label>
              <input type="number" id="food-fiber" name="foodFiber" className="form-input" value={foodFiber} onChange={(e) => setFoodFiber(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="food-protein">Protein (g)</label>
              <input type="number" id="food-protein" name="foodProtein" className="form-input" value={foodProtein} onChange={(e) => setFoodProtein(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="food-fat">Fat (g)</label>
              <input type="number" id="food-fat" name="foodFat" className="form-input" value={foodFat} onChange={(e) => setFoodFat(e.target.value)} />
            </div>
          </fieldset>
          <button type="submit" className="btn-secondary self-start">Log Food</button>
        </form>
      </section>


      <section className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">My Households</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {households.map((household) => (
            <article key={household.id} className="card">
              <h4 className="font-bold mb-2">{household.name}</h4>
              <p className="text-sm italic mb-2">Invite code: {household.code}</p>
              <ul className="list-disc list-inside">
                {household.members.map((member, i) => (
                  <li key={i}>{member}</li>
                ))}
              </ul>
            </article>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <form className="card flex flex-col gap-2" onSubmit={handleCreateHousehold}>
            <h4 className="font-bold">Create a household</h4>
            <label htmlFor="household-name-input">Household name</label>
            <input
              type="text"
              id="household-name-input"
              name="householdName"
              placeholder="e.g. Smith Family"
              className="form-input"
              value={newHouseholdName}
              onChange={(e) => setNewHouseholdName(e.target.value)}
            />
            <button type="submit" className="btn-primary self-start">Create</button>
          </form>

          <form className="card flex flex-col gap-2" onSubmit={handleJoinHousehold}>
            <h4 className="font-bold">Join a household</h4>
            <label htmlFor="household-code">Invite code</label>
            <input
              type="text"
              id="household-code"
              name="householdCode"
              placeholder="Invite code"
              className="form-input"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value)}
            />
            <button type="submit" className="btn-secondary self-start">Join</button>
            {joinMessage && <p className="text-sm italic mb-2">Invite code: {household.code}</p>}
          </form>
        </div>
      </section>
    </main>
  );
}