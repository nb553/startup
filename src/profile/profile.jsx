import React, { useState, useEffect, useRef } from 'react';
import { ingredientKnowledge, normalizeAllergenTerm } from '../shared/ingredientKnowledge';
import { HouseholdEvent, HouseholdNotifier } from '../shared/householdNotifier';

const commonAllergens = [
  'Almonds', 'Barley', 'Beef', 'Chicken', 'Chocolate', 'Coconut', 'Corn', 'Dairy',
  'Egg', 'Fish', 'Gluten', 'Legumes', 'Lactose', 'Milk', 'Mustard', 'Peanuts',
  'Pork', 'Sesame', 'Shellfish', 'Soy', 'Tree nuts', 'Vegan', 'Wheat',
];

const knowledgeAllergens = Object.entries(ingredientKnowledge).flatMap(([name, entry]) => [
  ...(entry.partOf?.length ? [name] : []),
  ...(entry.partOf || []),
  ...(entry.contains || []),
]);

function titleCase(value) {
  return value.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

const allergenOptionMap = new Map();
for (const name of [...commonAllergens, ...knowledgeAllergens].map(titleCase)) {
  const key = normalizeAllergenTerm(name);
  if (key && !allergenOptionMap.has(key)) allergenOptionMap.set(key, name);
}
const allergenOptions = [...allergenOptionMap.values()].sort((a, b) => a.localeCompare(b));

function normalizeAllergen(value) {
  return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, ' ');
}

function editDistance(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = old;
    }
  }
  return row[b.length];
}

function findSimilarAllergen(value) {
  const key = normalizeAllergen(value);
  if (!key) return '';
  const exact = allergenOptions.find((name) => normalizeAllergenTerm(name) === normalizeAllergenTerm(value));
  if (exact) return exact;
  const best = allergenOptions
    .map((name) => ({ name, distance: editDistance(key, normalizeAllergen(name)) }))
    .sort((a, b) => a.distance - b.distance)[0];
  return best && best.distance <= Math.max(1, Math.floor(key.length * 0.2)) ? best.name : '';
}

function comparableAllergen(value) {
  return normalizeAllergenTerm(findSimilarAllergen(value) || value);
}

export function Profile({ userName }) {
  const [email, setEmail] = useState(() => localStorage.getItem('userEmail') || '');
  const displayName = userName || email;
  const [profilePhotoUrl, setProfilePhotoUrl] = useState('');
  const [photoMessage, setPhotoMessage] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);

  useEffect(() => {
    fetch('/api/my/photo')
      .then((res) => (res.ok ? res.json() : { url: null }))
      .then((data) => setProfilePhotoUrl(data.url || ''))
      .catch(() => {});
  }, []);

  async function handleProfilePhotoChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setPhotoMessage('');
    try {
      const form = new FormData();
      form.append('photo', file);
      const res = await fetch('/api/my/photo', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.msg || 'Could not upload the profile image.');
      setProfilePhotoUrl(data.url || '');
      setPhotoMessage('Profile photo saved.');
    } catch (error) {
      setPhotoMessage(error.message || 'Could not upload the profile image.');
    } finally {
      setPhotoBusy(false);
      event.target.value = '';
    }
  }

  async function removeProfilePhoto() {
    setPhotoBusy(true);
    setPhotoMessage('');
    try {
      const res = await fetch('/api/my/photo', { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not remove the profile photo.');
      setProfilePhotoUrl('');
      setPhotoMessage('Profile photo removed.');
    } catch (error) {
      setPhotoMessage(error.message || 'Could not remove the profile photo.');
    } finally {
      setPhotoBusy(false);
    }
  }

  useEffect(() => {
    setEmail(localStorage.getItem('userEmail') || '');
  }, []);
  const [allergens, setAllergens] = useState([]);
  const [allergensLoaded, setAllergensLoaded] = useState(false);
  const [allergenLoadError, setAllergenLoadError] = useState(false);
  const lastSavedAllergens = useRef(null);

  const [mayContainLevel, setMayContainLevel] = useState('Severe allergy');
  const [mayContainLoaded, setMayContainLoaded] = useState(false);
  const [mayContainSaving, setMayContainSaving] = useState(false);
  const [mayContainMessage, setMayContainMessage] = useState('');

  useEffect(() => {
    fetch('/api/my/may-contain-level')
      .then((res) => {
        if (!res.ok) throw new Error('Could not load your cross-contact setting');
        return res.json();
      })
      .then((data) => {
        setMayContainLevel(data.level === 'Caution' ? 'Caution' : 'Severe allergy');
        setMayContainLoaded(true);
      })
      .catch(() => setMayContainMessage('Cross-contact setting could not be loaded. Refresh before changing it.'));
  }, []);

  async function saveMayContainLevel(event) {
    event.preventDefault();
    setMayContainSaving(true);
    setMayContainMessage('');
    try {
      const res = await fetch('/api/my/may-contain-level', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ level: mayContainLevel }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.msg || 'Could not save the cross-contact setting.');
      setMayContainMessage('Cross-contact setting saved. Household recipe and Lookup flags will update.');
    } catch (error) {
      setMayContainMessage(error.message || 'Could not save the cross-contact setting.');
    } finally {
      setMayContainSaving(false);
    }
  }

  useEffect(() => {
    fetch('/api/my/allergens')
      .then((res) => {
        if (!res.ok) throw new Error('Could not load your allergy and restriction profile');
        return res.json();
      })
      .then((data) => {
        setAllergens(data);
        setAllergensLoaded(true);
      })
      .catch(() => setAllergenLoadError(true));
  }, []);

  const [newAllergen, setNewAllergen] = useState('');
  const [useCustomAllergen, setUseCustomAllergen] = useState(false);
  const [allergenMessage, setAllergenMessage] = useState('');
  const [editingAllergenId, setEditingAllergenId] = useState(null);
  const [editAllergenName, setEditAllergenName] = useState('');
  const [editAllergenLevel, setEditAllergenLevel] = useState('Severe allergy');
  const [allergenSaveMessage, setAllergenSaveMessage] = useState('');
  const [newLevel, setNewLevel] = useState('Severe allergy');

  const [goals, setGoals] = useState([]);
  const [goalsLoaded, setGoalsLoaded] = useState(false);
  const [goalsLoadError, setGoalsLoadError] = useState(false);
  const [editingGoalIndex, setEditingGoalIndex] = useState(null);
  const [editGoalNutrient, setEditGoalNutrient] = useState('Sodium (mg)');
  const [editGoalType, setEditGoalType] = useState('Maximum limit per day');
  const [editGoalAmount, setEditGoalAmount] = useState('');
  const [goalSaveMessage, setGoalSaveMessage] = useState('');

  useEffect(() => {
    fetch('/api/my/goals')
      .then((res) => {
        if (!res.ok) throw new Error('Could not load nutrition goals');
        return res.json();
      })
      .then((data) => {
        setGoals(data);
        setGoalsLoaded(true);
      })
      .catch(() => setGoalsLoadError(true));
  }, []);


  const [nutrient, setNutrient] = useState('Sodium (mg)');
  const [goalType, setGoalType] = useState('Maximum limit per day');
  const [goalAmount, setGoalAmount] = useState('');

  const [households, setHouseholds] = useState([]);
  const [householdsLoaded, setHouseholdsLoaded] = useState(false);
  const [householdMessage, setHouseholdMessage] = useState('');
  const [editingHouseholdId, setEditingHouseholdId] = useState(null);
  const [editHouseholdName, setEditHouseholdName] = useState('');

  useEffect(() => {
    fetch('/api/households')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        setHouseholds(data);
        setHouseholdsLoaded(true);
      })
      .catch((error) => {
        console.error('Households could not be loaded for allergen notifications:', error);
        setHouseholdsLoaded(true);
      });
  }, []);

  const [newHouseholdName, setNewHouseholdName] = useState('');
  const [joinCode, setJoinCode] = useState('');

  useEffect(() => {
    if (!allergensLoaded || !householdsLoaded) return;
    let active = true;
    const savedProfile = JSON.stringify(allergens);
    const isProfileChange = lastSavedAllergens.current !== null
      && lastSavedAllergens.current !== savedProfile;
    fetch('/api/my/allergens', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(allergens),
    }).then(async (res) => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.msg || 'Could not save allergy and restriction changes.');
      if (active) {
        setAllergenSaveMessage('Allergy and restriction changes saved.');
        if (isProfileChange) {
          if (households.length > 0 && HouseholdNotifier.socket.readyState === WebSocket.OPEN) {
            households.forEach((household) => {
              HouseholdNotifier.broadcastEvent(userName || 'You', HouseholdEvent.AllergensChanged, {
                householdId: household.id,
              });
            });
          } else if (households.length > 0) {
            console.warn('Allergen changes were saved, but the live household notification could not be sent because the WebSocket is not connected.');
          }
        }
        lastSavedAllergens.current = savedProfile;
      }
    }).catch((error) => {
      if (active) setAllergenSaveMessage(error.message || 'Could not save allergy and restriction changes.');
    });
    return () => { active = false; };
  }, [allergens, allergensLoaded, households, householdsLoaded, userName]);


  useEffect(() => {
    if (!goalsLoaded) return;
    let active = true;
    fetch('/api/my/goals', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(goals),
    }).then(async (res) => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.msg || 'Could not save nutrition goal changes.');
      if (active) setGoalSaveMessage('Nutrition goal changes saved.');
    }).catch((error) => {
      if (active) setGoalSaveMessage(error.message || 'Could not save nutrition goal changes.');
    });
    return () => { active = false; };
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
    const canonicalName = findSimilarAllergen(newAllergen) || titleCase(newAllergen.trim());
    const canonicalKey = comparableAllergen(canonicalName);
    const existing = allergens.find((allergen) => comparableAllergen(allergen.name) === canonicalKey);
    if (existing) {
      setAllergens((prev) => prev
        .filter((allergen) => allergen.id === existing.id || comparableAllergen(allergen.name) !== canonicalKey)
        .map((allergen) => allergen.id === existing.id
          ? { ...allergen, name: canonicalName, level: newLevel }
          : allergen));
      setAllergenMessage(`${canonicalName} was already on your profile; its level was updated.`);
    } else {
      setAllergens((prev) => [...prev, { id: crypto.randomUUID(), name: canonicalName, level: newLevel }]);
      setAllergenMessage(`Added ${canonicalName}.`);
    }
    setNewAllergen('');
    setUseCustomAllergen(false);
    setNewLevel('Severe allergy');
  }

  function handleCorrectAllergen(id, correctedName) {
    setAllergens((prev) => {
      const target = prev.find((allergen) => allergen.id === id);
      if (!target) return prev;
      const duplicate = prev.find((allergen) => allergen.id !== id
        && comparableAllergen(allergen.name) === comparableAllergen(correctedName));
      if (duplicate) {
        return prev.filter((allergen) => allergen.id !== id)
          .map((allergen) => allergen.id === duplicate.id
            ? { ...allergen, level: target.level, name: correctedName }
            : allergen);
      }
      return prev.map((allergen) => allergen.id === id ? { ...allergen, name: correctedName } : allergen);
    });
  }

  function handleRemoveAllergen(id) {
    setAllergens((prev) => prev.filter((a) => a.id !== id));
  }

  function startEditingAllergen(allergen) {
    setEditingAllergenId(allergen.id);
    setEditAllergenName(allergen.name);
    setEditAllergenLevel(allergen.level);
    setAllergenSaveMessage('');
  }

  function handleUpdateAllergen(event, id) {
    event.preventDefault();
    const name = findSimilarAllergen(editAllergenName) || titleCase(editAllergenName.trim());
    if (!name) return;
    const duplicate = allergens.find((item) => item.id !== id
      && comparableAllergen(item.name) === comparableAllergen(name));
    if (duplicate) {
      setAllergenSaveMessage(`${name} is already on your profile. Edit that entry instead.`);
      return;
    }
    setAllergens((prev) => prev.map((item) => item.id === id
      ? { ...item, name, level: editAllergenLevel }
      : item));
    setEditingAllergenId(null);
  }

  function handleAddGoal(e) {
    e.preventDefault();
    if (goalAmount === '' || !Number.isFinite(Number(goalAmount)) || Number(goalAmount) < 0) {
      setGoalSaveMessage('Enter a non-negative amount for the nutrition goal.');
      return;
    }
    setGoals((prev) => [...prev, { nutrient, goalType, amount: goalAmount }]);
    setGoalAmount('');
  }

  function startEditingGoal(index, goal) {
    setEditingGoalIndex(index);
    setEditGoalNutrient(goal.nutrient);
    setEditGoalType(goal.goalType);
    setEditGoalAmount(String(goal.amount));
    setGoalSaveMessage('');
  }

  function handleUpdateGoal(event, index) {
    event.preventDefault();
    if (editGoalAmount === '' || !Number.isFinite(Number(editGoalAmount)) || Number(editGoalAmount) < 0) return;
    setGoals((prev) => prev.map((goal, goalIndex) => goalIndex === index
      ? { ...goal, nutrient: editGoalNutrient, goalType: editGoalType, amount: editGoalAmount }
      : goal));
    setEditingGoalIndex(null);
  }

  function handleRemoveGoal(index) {
    setGoals((prev) => prev.filter((_, goalIndex) => goalIndex !== index));
    setEditingGoalIndex(null);
  }

  async function handleCreateHousehold(e) {
    e.preventDefault();
    if (!newHouseholdName.trim()) return;
    setHouseholdMessage('');
    try {
      const res = await fetch('/api/households', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newHouseholdName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.msg || 'Could not create the household.');
      setHouseholds((prev) => [...prev, data]);
      setNewHouseholdName('');
    } catch (error) {
      setHouseholdMessage(error.message || 'Could not create the household.');
    }
  }

  async function handleJoinHousehold(e) {
    e.preventDefault();
    if (!joinCode.trim()) return;
    setHouseholdMessage('');
    try {
      const res = await fetch('/api/households/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: joinCode.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.msg || 'No household found for that code.');
      setHouseholds((prev) => [...prev.filter((item) => item.id !== data.id), data]);
      setHouseholdMessage(`Joined ${data.name}.`);
      setJoinCode('');
    } catch (error) {
      setHouseholdMessage(error.message || 'Could not join the household.');
    }
  }

  async function saveHouseholdName(event, householdId) {
    event.preventDefault();
    const name = editHouseholdName.trim();
    if (!name) return;
    setHouseholdMessage('');
    try {
      const res = await fetch(`/api/households/${householdId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.msg || 'Could not rename the household.');
      setHouseholds((prev) => prev.map((item) => item.id === householdId ? data : item));
      setEditingHouseholdId(null);
      setHouseholdMessage('Household name saved.');
    } catch (error) {
      setHouseholdMessage(error.message || 'Could not rename the household.');
    }
  }

  async function leaveHousehold(household) {
    if (!window.confirm(`Leave ${household.name}?`)) return;
    setHouseholdMessage('');
    try {
      const res = await fetch(`/api/households/${household.id}/membership`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.msg || 'Could not leave the household.');
      setHouseholds((prev) => prev.filter((item) => item.id !== household.id));
      setHouseholdMessage(data.deleted
        ? `Left ${household.name}. The empty household was removed.`
        : `Left ${household.name}.`);
    } catch (error) {
      setHouseholdMessage(error.message || 'Could not leave the household.');
    }
  }


  return (
    <main className="flex-1 max-w-4xl mx-auto w-full p-4 md:p-8 flex flex-col gap-8">
      <h2 className="text-xl md:text-2xl">My Profile</h2>

      <section className="card flex flex-col gap-4 items-start">
        <div className="flex flex-col gap-2">
          <div className="profile-photo-control">
            {profilePhotoUrl && <img className="profile-photo" src={profilePhotoUrl} alt={`${displayName}'s profile`} />}
            <label htmlFor="profile-photo-upload" className="font-bold">Profile photo</label>
            <input
              id="profile-photo-upload"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleProfilePhotoChange}
              disabled={photoBusy}
            />
            <p className="text-sm">JPEG, PNG, or WebP; up to 2 MB.</p>
            {profilePhotoUrl && <button type="button" className="btn btn-secondary self-start" onClick={removeProfilePhoto} disabled={photoBusy}>Remove photo</button>}
            {photoMessage && <p role="status">{photoMessage}</p>}
          </div>
          {displayName && <h3 className="text-lg font-bold">{displayName}</h3>}
          {email && <p>{email}</p>}


          <h4 className="font-bold">Allergens &amp; Restrictions</h4>
          {allergenLoadError && <p role="alert">Your profile could not be loaded. Refresh before changing allergies or restrictions.</p>}
          <ul className="list-disc list-inside">
            {allergens.map((a) => (
              <li key={a.id}>
                {editingAllergenId === a.id ? (
                  <form className="flex flex-wrap items-center gap-2 my-2" onSubmit={(event) => handleUpdateAllergen(event, a.id)}>
                    <label className="sr-only" htmlFor={`edit-allergen-name-${a.id}`}>Allergen or restriction name</label>
                    <input
                      id={`edit-allergen-name-${a.id}`}
                      className="form-input"
                      value={editAllergenName}
                      maxLength="80"
                      onChange={(event) => setEditAllergenName(event.target.value)}
                      required
                    />
                    <label className="sr-only" htmlFor={`edit-allergen-level-${a.id}`}>Type</label>
                    <select
                      id={`edit-allergen-level-${a.id}`}
                      className="form-input"
                      value={editAllergenLevel}
                      onChange={(event) => setEditAllergenLevel(event.target.value)}
                      disabled={!allergensLoaded}
                    >
                      <option>Severe allergy</option>
                      <option>Mild allergy</option>
                      <option>Intolerance</option>
                      <option>Dietary preference</option>
                    </select>
                    <button type="submit" className="btn btn-secondary" disabled={!allergensLoaded}>Save</button>
                    <button type="button" className="btn btn-secondary" onClick={() => setEditingAllergenId(null)}>Cancel</button>
                  </form>
                ) : <>
                {a.level === 'Severe allergy' ? (
                  <span className="flagged">{a.name}</span>
                ) : a.level === 'Mild allergy' ? (
                  <span className="flagged-caution">{a.name}</span>
                ) : a.level === 'Intolerance' ? (
                  <span className="flagged-caution">{a.name}</span>
                ) : (
                  a.name
                )}{' '}
                &mdash; {a.level.toLowerCase()}{' '}
                {findSimilarAllergen(a.name)
                  && normalizeAllergen(findSimilarAllergen(a.name)) !== normalizeAllergen(a.name)
                  && (
                    <span className="text-sm">
                      Check spelling: did you mean {findSimilarAllergen(a.name)}?{' '}
                      <button
                        type="button"
                        onClick={() => handleCorrectAllergen(a.id, findSimilarAllergen(a.name))}
                        className="underline bg-transparent border-0 p-0 cursor-pointer"
                      >
                        Correct
                      </button>{' '}
                    </span>
                  )}
                <button
                  type="button"
                  onClick={() => startEditingAllergen(a)}
                  disabled={!allergensLoaded}
                  className="underline bg-transparent border-0 p-0 cursor-pointer text-sm ml-2"
                >
                  (edit)
                </button>{' '}
                <button
                  type="button"
                  onClick={() => handleRemoveAllergen(a.id)}
                  disabled={!allergensLoaded}
                  className="underline bg-transparent border-0 p-0 cursor-pointer text-sm"
                >
                  (delete)
                </button>
                </>}
              </li>
            ))}
          </ul>
          {allergenSaveMessage && <p className="text-sm" role="status">{allergenSaveMessage}</p>}

          <form className="flex flex-col gap-2 max-w-sm" onSubmit={handleAddAllergen}>
            <fieldset className="border border-[var(--navy)]/20 rounded p-3 flex flex-col gap-2">
              <legend className="px-1 font-bold">Add an allergen or restriction</legend>
              <div className="flex flex-col gap-1">
                <label htmlFor="new-allergen-choice">Allergen or restriction</label>
                <select
                  id="new-allergen-choice"
                  name="newAllergenChoice"
                  className="form-input"
                  value={useCustomAllergen ? '__custom__' : newAllergen}
                  required
                  disabled={!allergensLoaded}
                  onChange={(e) => {
                    if (e.target.value === '__custom__') {
                      setUseCustomAllergen(true);
                      setNewAllergen('');
                    } else {
                      setUseCustomAllergen(false);
                      setNewAllergen(e.target.value);
                    }
                    setAllergenMessage('');
                  }}
                >
                  <option value="" disabled>Choose an allergen or restriction</option>
                  {allergenOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                  <option value="__custom__">Other — type your own</option>
                </select>
                {useCustomAllergen && (
                  <input
                    type="text"
                    id="new-allergen"
                    name="newAllergen"
                    placeholder="Type an allergen or restriction"
                    className="form-input"
                    value={newAllergen}
                    onChange={(e) => { setNewAllergen(e.target.value); setAllergenMessage(''); }}
                    required
                    disabled={!allergensLoaded}
                  />
                )}
                {useCustomAllergen && findSimilarAllergen(newAllergen)
                  && normalizeAllergen(findSimilarAllergen(newAllergen)) !== normalizeAllergen(newAllergen)
                  && <p className="text-sm" role="status">Similar known term: {findSimilarAllergen(newAllergen)}. Saving will use that spelling.</p>}
                {allergenMessage && <p className="text-sm" role="status">{allergenMessage}</p>}
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="severity">Severity</label>
                <select
                  id="severity"
                  name="severity"
                  className="form-input"
                  value={newLevel}
                  onChange={(e) => setNewLevel(e.target.value)}
                  disabled={!allergensLoaded}
                >
                  <option>Severe allergy</option>
                  <option>Mild allergy</option>
                  <option>Intolerance</option>
                  <option>Dietary preference</option>
                </select>
              </div>
            </fieldset>
            <button type="submit" className="btn btn-primary self-start" disabled={!allergensLoaded}>Save</button>
          </form>

          <form className="cross-contact-setting" onSubmit={saveMayContainLevel}>
            <fieldset className="border border-[var(--navy)]/20 rounded p-3 flex flex-col gap-2">
              <legend className="px-1 font-bold">May contain cross-contact</legend>
              <p>Choose how possible cross-contact is flagged for your profile. Known ingredients still use each allergen’s own severity.</p>
              <label htmlFor="may-contain-level">Flag as</label>
              <select
                id="may-contain-level"
                className="form-input"
                value={mayContainLevel}
                onChange={(event) => setMayContainLevel(event.target.value)}
                disabled={!mayContainLoaded || mayContainSaving}
              >
                <option value="Severe allergy">Severe allergy</option>
                <option value="Caution">Caution</option>
              </select>
              <button type="submit" className="btn btn-secondary self-start" disabled={!mayContainLoaded || mayContainSaving}>
                {mayContainSaving ? 'Saving…' : 'Save cross-contact setting'}
              </button>
              {mayContainMessage && <p role="status">{mayContainMessage}</p>}
            </fieldset>
          </form>
        </div>
      </section>

      <section className="card flex flex-col gap-4 max-w-md">
        <h3 className="text-lg font-bold">Nutrition Goals</h3>
        {goalsLoadError && <p role="alert">Nutrition goals could not be loaded. Refresh before editing them.</p>}
        {goals.length > 0 && (
          <ul className="list-disc list-inside">
            {goals.map((g, i) => (
              <li key={i}>
                {editingGoalIndex === i ? (
                  <form className="flex flex-wrap items-center gap-2 my-2" onSubmit={(event) => handleUpdateGoal(event, i)}>
                    <label className="sr-only" htmlFor={`edit-goal-nutrient-${i}`}>Nutrient</label>
                    <select id={`edit-goal-nutrient-${i}`} className="form-input" value={editGoalNutrient} onChange={(event) => setEditGoalNutrient(event.target.value)}>
                      <option>Sodium (mg)</option><option>Calories (kcal)</option><option>Protein (g)</option>
                      <option>Sugar (g)</option><option>Fiber (g)</option><option>Fat (g)</option>
                    </select>
                    <label className="sr-only" htmlFor={`edit-goal-type-${i}`}>Goal type</label>
                    <select id={`edit-goal-type-${i}`} className="form-input" value={editGoalType} onChange={(event) => setEditGoalType(event.target.value)}>
                      <option>Minimum needed per day</option><option>Maximum limit per day</option>
                    </select>
                    <label className="sr-only" htmlFor={`edit-goal-amount-${i}`}>Amount</label>
                    <input id={`edit-goal-amount-${i}`} type="number" min="0" step="any" className="form-input" value={editGoalAmount} onChange={(event) => setEditGoalAmount(event.target.value)} required />
                    <button type="submit" className="btn btn-secondary" disabled={!goalsLoaded}>Save</button>
                    <button type="button" className="btn btn-secondary" onClick={() => setEditingGoalIndex(null)}>Cancel</button>
                  </form>
                ) : <>
                  {g.nutrient} &mdash; {g.goalType.toLowerCase()}: {g.amount}{' '}
                  <button type="button" className="underline bg-transparent border-0 p-0 cursor-pointer text-sm" onClick={() => startEditingGoal(i, g)} disabled={!goalsLoaded}>(edit)</button>{' '}
                  <button type="button" className="underline bg-transparent border-0 p-0 cursor-pointer text-sm" onClick={() => handleRemoveGoal(i)} disabled={!goalsLoaded}>(delete)</button>
                </>}
              </li>
            ))}
          </ul>
        )}
        {goalSaveMessage && <p className="text-sm" role="status">{goalSaveMessage}</p>}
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
                min="0"
                step="any"
                className="form-input"
                value={goalAmount}
                onChange={(e) => setGoalAmount(e.target.value)}
              />
            </div>
          </fieldset>
          <button type="submit" className="btn btn-secondary self-start" disabled={!goalsLoaded}>Save Goal</button>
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
          <button type="submit" className="btn btn-secondary self-start">Log Food</button>
        </form>
      </section>


      <section className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">My Households</h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {households.map((household) => (
            <article key={household.id} className="card">
              {editingHouseholdId === household.id ? (
                <form className="flex flex-col gap-2 mb-3" onSubmit={(event) => saveHouseholdName(event, household.id)}>
                  <label htmlFor={`edit-household-${household.id}`}>Household name</label>
                  <input id={`edit-household-${household.id}`} className="form-input" value={editHouseholdName} onChange={(event) => setEditHouseholdName(event.target.value)} required maxLength="80" />
                  <div className="flex gap-2">
                    <button type="submit" className="btn btn-secondary">Save name</button>
                    <button type="button" className="btn btn-secondary" onClick={() => setEditingHouseholdId(null)}>Cancel</button>
                  </div>
                </form>
              ) : <>
                <h4 className="font-bold mb-2">{household.name}</h4>
                <button type="button" className="underline bg-transparent border-0 p-0 cursor-pointer text-sm mb-2" onClick={() => { setEditingHouseholdId(household.id); setEditHouseholdName(household.name); }}>
                  Edit household name
                </button>
              </>}
              <p className="text-sm italic mb-2">Invite code: {household.code}</p>
              <ul className="list-disc list-inside">
                {household.members.map((member, i) => (
                  <li key={i}>{member}</li>
                ))}
              </ul>
              <button type="button" className="btn btn-secondary mt-3" onClick={() => leaveHousehold(household)}>Leave household</button>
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
            <button type="submit" className="btn btn-primary self-start">Create</button>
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
            <button type="submit" className="btn btn-secondary self-start">Join</button>
          </form>
        </div>
        {householdMessage && <p role="status">{householdMessage}</p>}
      </section>
    </main>
  );
}
