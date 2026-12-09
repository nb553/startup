import React, { useState, useEffect, useRef } from 'react';
import { getIngredientFlags, normalizeAllergenTerm } from '../shared/ingredientKnowledge';
import { HouseholdEvent, HouseholdNotifier } from '../shared/householdNotifier';
import { displayEmailName, displayMemberName, formatProfileTerms } from '../shared/displayName';
import { AllergenFlagBars } from '../shared/allergenFlagBars';

const nutritionSourceColors = ['#2a9d8f', '#457b9d', '#e9c46a', '#9b5de5', '#f4a261', '#5a8f7b', '#d1495b'];

// A recipe's nutrition: stored values win, anything missing is
// computed from its ingredient list. Nobody types fiber grams
// for a recipe by hand.
function recipeNutrition(r) {
  const details = r.nutritionDetails || {};
  return {
    sodiumMg: r.sodium ?? null,
    calories: r.calories ?? null,
    carbsG: details.carbsG ?? null,
    sugarG: details.sugarG ?? null,
    fiberG: details.fiberG ?? null,
    proteinG: details.proteinG ?? null,
    fatG: details.fatG ?? null,
  };
}

function formatNutritionAmount(value) {
  return Number.isFinite(value)
    ? new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value)
    : value;
}

async function fetchRecipeNutrition(ingredients, ingredientAmounts = []) {
  const res = await fetch('/api/food/recipe-nutrition', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ingredients, amounts: ingredientAmounts }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.msg || 'Could not calculate recipe nutrition. Please try again.');
  }
  if (!data.totals || !Array.isArray(data.ingredients)) {
    throw new Error('The nutrition service returned an invalid response. Please try again.');
  }
  return data;
}

async function readApiResponse(res) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

function keepMatchingProductLinks(previousIngredients, nextIngredients, productLinks = []) {
  const usedIndexes = new Set();
  return nextIngredients.map((ingredient) => {
    const previousIndex = previousIngredients.findIndex((previousIngredient, index) =>
      !usedIndexes.has(index) && previousIngredient === ingredient
    );
    if (previousIndex < 0) return null;
    usedIndexes.add(previousIndex);
    return productLinks[previousIndex] || null;
  });
}

function parseRecipeDraft(ingredientsText, amountsText) {
  const rawIngredients = String(ingredientsText || '').split('\n').map((line) => line.trim());
  const rawAmounts = String(amountsText || '').split('\n').map((line) => line.trim());
  const parsed = rawIngredients.map((line, index) => {
    const divider = line.indexOf('|');
    if (divider < 0) return { amount: rawAmounts[index] || '', ingredient: line };
    return {
      amount: rawAmounts[index] || line.slice(0, divider).trim(),
      ingredient: line.slice(divider + 1).trim(),
    };
  }).filter((line) => line.ingredient);
  return {
    ingredients: parsed.map((line) => line.ingredient),
    ingredientAmounts: parsed.map((line) => line.amount),
  };
}

function recipeIngredientDraft(recipe) {
  return (recipe.ingredients || []).join('\n');
}

function recipeAmountDraft(recipe) {
  return (recipe.ingredients || []).map((_ingredient, index) => recipe.ingredientAmounts?.[index] || '').join('\n');
}

function groupRecipeFamilies(recipes) {
  const grouped = new Map();
  for (const recipe of recipes) {
    const familyId = recipe.familyId || recipe.id;
    if (!grouped.has(familyId)) grouped.set(familyId, []);
    grouped.get(familyId).push(recipe);
  }
  return [...grouped.entries()].map(([familyId, versions]) => ({
    familyId,
    versions: versions.slice().sort((a, b) => {
      if (a.id === familyId) return -1;
      if (b.id === familyId) return 1;
      return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
    }),
  }));
}

function RecipeCard({ versions, householdName, members, profilesLoaded, goals, currentUserEmail, currentUserName, onDelete, onSave, onAddAlternative, onPropose, onVoteProposal, onApplyProposal, onUploadPhoto, onRemovePhoto }) {
  const [selectedVersionId, setSelectedVersionId] = useState(versions[0]?.id || '');
  const recipe = versions.find((version) => version.id === selectedVersionId) || versions[0];
  const [isExpanded, setIsExpanded] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(recipe.name);
  const [editIngredients, setEditIngredients] = useState(recipeIngredientDraft(recipe));
  const [editAmounts, setEditAmounts] = useState(recipeAmountDraft(recipe));
  const [editInstructions, setEditInstructions] = useState(recipe.instructions || '');
  const [alternativeLabel, setAlternativeLabel] = useState('Alternative version');
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [pendingIngredientDecisions, setPendingIngredientDecisions] = useState({});
  const [proposalError, setProposalError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMessage, setPhotoMessage] = useState('');
  const recipePhotoInputRef = useRef(null);
  const nutrition = recipeNutrition(recipe);
  const hasOpenProposal = (recipe.proposals || []).some((proposal) => ['pending', 'approved'].includes(proposal.status));
  // Prefer the saved decisions, and recover older applied proposals from their
  // persisted change list when that decision array is absent or incomplete.
  const appliedIngredientDecisions = [
    ...(recipe.ingredientDecisions || []),
    ...(recipe.proposals || [])
      .filter((proposal) => proposal.status === 'applied')
      .flatMap((proposal) => (proposal.changes || []).map((change) => ({
        ...change,
        proposalId: proposal.id,
      }))),
  ].filter((decision, index, all) => all.findIndex((item) =>
    item.proposalId === decision.proposalId
    && item.ingredient === decision.ingredient
    && item.action === decision.action
    && item.replacement === decision.replacement
  ) === index);

  async function prepareEditedRecipe() {
    const name = editName.trim();
    const { ingredients, ingredientAmounts } = parseRecipeDraft(editIngredients, editAmounts);
    if (!name || ingredients.length === 0) throw new Error('Add a recipe name and at least one ingredient.');

    const nutritionData = await fetchRecipeNutrition(ingredients, ingredientAmounts);
    const { totals } = nutritionData;
    return {
      ...recipe,
      name,
      ingredients,
      ingredientAmounts,
      instructions: editInstructions.trim(),
      ingredientProducts: keepMatchingProductLinks(
        recipe.ingredients,
        ingredients,
        recipe.ingredientProducts || []
      ),
      ingredientDecisions: ingredients.join('\n') === recipe.ingredients.join('\n')
        ? (recipe.ingredientDecisions || [])
        : [],
      sodium: totals.sodiumMg,
      calories: totals.calories,
      nutritionDetails: {
        sugarG: totals.sugarG,
        fiberG: totals.fiberG,
        proteinG: totals.proteinG,
        fatG: totals.fatG,
      },
    };
  }

  async function handleEditSubmit(e, saveAsAlternative = false) {
    e.preventDefault();
    setIsSaving(true);
    setSaveError('');
    try {
      const updatedRecipe = await prepareEditedRecipe();
      const result = saveAsAlternative
        ? await onAddAlternative(recipe, updatedRecipe, alternativeLabel.trim() || 'Alternative version')
        : await onSave(updatedRecipe);
      if (result.ok) {
        if (saveAsAlternative && result.recipe?.id) setSelectedVersionId(result.recipe.id);
        setIsEditing(false);
        setPendingIngredientDecisions({});
      } else {
        setSaveError(result.message || 'Could not save the recipe. Please try again.');
      }
    } catch (error) {
      console.error('Recipe edit nutrition or save request failed:', error);
      setSaveError(error.message || 'Could not save the recipe. Please check your connection and try again.');
    } finally {
      setIsSaving(false);
    }
  }

  function startEditing() {
    setEditName(recipe.name);
    setEditIngredients(recipeIngredientDraft(recipe));
    setEditAmounts(recipeAmountDraft(recipe));
    setEditInstructions(recipe.instructions || '');
    setAlternativeLabel('Alternative version');
    setSaveError('');
    setIsExpanded(true);
    setIsEditing(true);
  }

  function chooseIngredientDecision(index, name, decision) {
    const id = `${index}:${name}`;
    setPendingIngredientDecisions((current) => {
      const next = { ...current };
      if (next[id]?.action === decision.action && next[id]?.replacement === decision.replacement) {
        delete next[id];
      } else {
        next[id] = { ingredient: name, ...decision };
      }
      return next;
    });
  }

  async function saveIngredientDecisions() {
    const changes = Object.entries(pendingIngredientDecisions);
    if (!changes.length) return;
    setIsSaving(true);
    setProposalError('');
    try {
      const proposedChanges = changes.map(([id, decision]) => ({
        index: Number(id.slice(0, id.indexOf(':'))),
        ingredient: decision.ingredient,
        action: decision.action,
        ...(decision.replacement ? { replacement: decision.replacement } : {}),
        ...(decision.custom ? { custom: true } : {}),
      }));
      const result = await onPropose(recipe, proposedChanges);
      if (result.ok) {
        setPendingIngredientDecisions({});
      } else {
        setProposalError(result.message || 'Could not submit the proposal. Please try again.');
      }
    } catch (error) {
      setProposalError(error.message || 'Could not submit the proposal. Please try again.');
    } finally {
      setIsSaving(false);
    }
  }

  async function voteOnProposal(proposal, approve) {
    setIsSaving(true);
    setProposalError('');
    const result = await onVoteProposal(recipe, proposal.id, approve);
    if (!result.ok) setProposalError(result.message || 'Could not save your vote.');
    setIsSaving(false);
  }

  async function applyApprovedProposal(proposal) {
    setIsSaving(true);
    setProposalError('');
    const result = await onApplyProposal(recipe, proposal);
    if (!result.ok) setProposalError(result.message || 'Could not apply the approved proposal.');
    setIsSaving(false);
  }

  async function handlePhotoChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setPhotoBusy(true);
    setPhotoMessage('');
    const result = await onUploadPhoto(recipe, file);
    if (!result.ok) setPhotoMessage(result.message || 'Could not upload the recipe photo.');
    else setPhotoMessage('Recipe photo saved.');
    setPhotoBusy(false);
    event.target.value = '';
  }

  async function handlePhotoRemove() {
    setPhotoBusy(true);
    setPhotoMessage('');
    const result = await onRemovePhoto(recipe);
    if (!result.ok) setPhotoMessage(result.message || 'Could not remove the recipe photo.');
    else setPhotoMessage('Recipe photo removed.');
    setPhotoBusy(false);
  }

  function goalText(nutrient, value, unit) {
    if (!Number.isFinite(value)) return '';
    const goal = (goals || []).find((g) => g.nutrient === nutrient);
    if (!goal) return '';
    const pct = Math.round((value / Number(goal.amount)) * 100);
    const amount = Number(goal.amount).toLocaleString('en-US');
    const kind = goal.goalType === 'Maximum limit per day' ? 'limit' : 'goal';
    return ` — ${pct}% of your ${amount}${unit}/day ${kind}`;
  }

  return (
    <article className="card flex flex-col gap-2">
      <div className="recipe-card-heading">
        <div>
          {householdName && <p className="text-xs font-bold">Household: {householdName}</p>}
          <h4 className="font-bold recipe-name-display">{recipe.name}</h4>
          {!isEditing && recipe.createdBy && (
            <p className="text-sm italic">
              Added by: {recipe.createdBy === currentUserEmail && currentUserName
                ? currentUserName
                : members.find((member) => member.email === recipe.createdBy)?.name || displayEmailName(recipe.createdBy)}
            </p>
          )}
        </div>
        {versions.length > 1 && (
          <label className="recipe-version-picker">
            <span>Version</span>
            <select className="form-input" value={recipe.id} disabled={isEditing} onChange={(event) => setSelectedVersionId(event.target.value)}>
              {versions.map((version) => (
                <option key={version.id} value={version.id}>
                  {version.id === (version.familyId || version.id) ? 'Original' : (version.versionLabel || 'Alternative')}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="btn btn-secondary recipe-expand-button"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((expanded) => !expanded)}
        >
          {isExpanded ? 'Collapse' : 'Expand'}
        </button>
      </div>

      {isExpanded && <div className="recipe-card-details">
          {isEditing ? (
        <form className="flex flex-col gap-2" onSubmit={handleEditSubmit}>
          <div className="flex flex-col gap-1">
            <label htmlFor={`recipe-name-${recipe.id}`}>Recipe name</label>
            <input
              id={`recipe-name-${recipe.id}`}
              className="form-input"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`recipe-ingredients-${recipe.id}`}>Ingredients (one per line)</label>
            <textarea
              id={`recipe-ingredients-${recipe.id}`}
              className="form-input"
              value={editIngredients}
              onChange={(e) => setEditIngredients(e.target.value)}
              placeholder={'milk\neggs\nsalt'}
              required
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`recipe-amounts-${recipe.id}`}>Amounts</label>
            <textarea
              id={`recipe-amounts-${recipe.id}`}
              className="form-input"
              value={editAmounts}
              onChange={(e) => setEditAmounts(e.target.value)}
              placeholder={'1 cup\n2\nto taste'}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`recipe-instructions-${recipe.id}`}>Steps</label>
            <textarea
              id={`recipe-instructions-${recipe.id}`}
              className="form-input"
              value={editInstructions}
              onChange={(event) => setEditInstructions(event.target.value)}
              placeholder="Write the preparation steps, one per line."
              rows={5}
            />
          </div>
          {saveError && <p className="flagged" role="alert">{saveError}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              {isSaving ? 'Saving…' : 'Save'}
            </button>
            <label className="flex flex-col gap-1 min-w-48">
              <span>Alternative name</span>
              <input className="form-input" value={alternativeLabel} onChange={(event) => setAlternativeLabel(event.target.value)} maxLength={60} />
            </label>
            <button type="button" className="btn btn-secondary" disabled={isSaving} onClick={(event) => handleEditSubmit(event, true)}>
              Save as alternative
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={isSaving}
              onClick={() => { setIsEditing(false); setSaveError(''); }}
            >
              Cancel
            </button>
          </div>
        </form>
      ) : null}
      {!isEditing && String(recipe.instructions || '').trim() && (
        <details className="recipe-instructions">
          <summary className="font-bold">Recipe steps</summary>
          {String(recipe.instructions || '').split('\n').map((step) => step.trim()).filter(Boolean).length > 0 ? (
            <ol className="list-decimal list-outside pl-5">
              {String(recipe.instructions).split('\n').map((step) => step.trim()).filter(Boolean).map((step, index) => <li key={index}>{step}</li>)}
            </ol>
          ) : null}
        </details>
      )}
      {recipe.image && <img src={recipe.image} alt={recipe.name} className="recipe-photo-preview rounded w-full max-h-96 object-contain bg-white" />}
      {!isEditing && <div className="recipe-photo-control">
        <input
          ref={recipePhotoInputRef}
          id={`recipe-photo-${recipe.id}`}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          onChange={handlePhotoChange}
          disabled={photoBusy}
        />
        <button type="button" className="btn btn-secondary self-start" onClick={() => recipePhotoInputRef.current?.click()} disabled={photoBusy}>
          {photoBusy ? 'Saving photo…' : recipe.image ? 'Change photo' : 'Add photo'}
        </button>
        {recipe.image && <button type="button" className="btn btn-secondary self-start" onClick={handlePhotoRemove} disabled={photoBusy}>Remove photo</button>}
        {photoMessage && <p role="status">{photoMessage}</p>}
      </div>}
      {!isEditing && <ul className="list-disc list-inside">
        {appliedIngredientDecisions.filter((decision) => decision.action === 'omit').map((decision) => (
          <li className="recipe-ingredient-removed" key={`omitted-${decision.proposalId}-${decision.ingredient}`}>
            {decision.ingredient}
          </li>
        ))}
        {recipe.ingredients.flatMap((name, index) => {
          const omitted = appliedIngredientDecisions.some((decision) =>
            decision.action === 'omit' && decision.ingredient === name
          );
          return omitted ? [] : [{ name, index }];
        }).map(({ name, index: i }) => {
          const replacementForOriginal = appliedIngredientDecisions.find((decision) =>
            decision.action === 'replace' && decision.ingredient === name
          );
          if (replacementForOriginal && recipe.ingredients.includes(replacementForOriginal.replacement)) return null;
          const appliedReplacement = appliedIngredientDecisions.find((decision) =>
            decision.action === 'replace' && decision.replacement === name
          );
          const displayName = replacementForOriginal?.replacement || name;
          const originalName = appliedReplacement?.ingredient || replacementForOriginal?.ingredient;
          const flags = getIngredientFlags(displayName, { members });
          const linkedProduct = replacementForOriginal ? null : recipe.ingredientProducts?.[i] || null;
          const linkedIngredientFlags = linkedProduct
            ? linkedProduct.ingredients.map((productIngredient) => {
              const details = linkedProduct.ingredientInfo?.[productIngredient] || {};
              return {
                name: productIngredient,
                flags: getIngredientFlags(productIngredient, {
                  members,
                  ancestors: details.ancestors || [],
                }),
              };
            })
            : [];
          const productSevere = [...new Set(linkedIngredientFlags.flatMap(({ flags: productFlags }) => productFlags.severe))];
          const productMild = [...new Set(linkedIngredientFlags.flatMap(({ flags: productFlags }) => productFlags.mild))];
          const productCaution = [...new Set(linkedIngredientFlags.flatMap(({ flags: productFlags }) => productFlags.caution))];
          const productCheck = [...new Set(linkedIngredientFlags.flatMap(({ flags: productFlags }) => productFlags.check))];
          const hasAllergenFlags = flags.severe.length > 0 || flags.mild.length > 0
            || flags.caution.length > 0 || flags.check.length > 0;
          return (
            <li key={i}>
              {recipe.ingredientAmounts?.[i] && <strong>{recipe.ingredientAmounts[i]} </strong>}
              {originalName && <span className="recipe-ingredient-removed">{originalName} → </span>}
              {hasAllergenFlags ? <AllergenFlagBars ingredient={displayName} flags={flags} /> : displayName}
              {linkedProduct && (
                <div className="linked-product-check mt-2 p-2 rounded border border-[var(--navy)]/15">
                  <p>
                    Package linked: <strong>{linkedProduct.brand ? `${linkedProduct.brand} — ` : ''}{linkedProduct.name}</strong>
                    {linkedProduct.upc ? ` (UPC ${linkedProduct.upc})` : ''}
                  </p>
                  {profilesLoaded ? (
                    <>
                      {linkedIngredientFlags.map(({ name: productIngredient, flags: productFlags }) => (
                        <AllergenFlagBars key={productIngredient} ingredient={productIngredient} flags={productFlags} />
                      ))}
                      {productSevere.length === 0 && productMild.length === 0 && productCaution.length === 0 && productCheck.length === 0
                        && <p>No known household allergen match in this package label.</p>}
                    </>
                  ) : (
                    <p role="status">Package label has not been checked because household profiles are unavailable.</p>
                  )}
                  <details>
                    <summary>Package ingredient breakdown</summary>
                    <ul className="list-disc list-inside">
                      {linkedIngredientFlags.map(({ name: productIngredient, flags: productFlags }, productIndex) => (
                        <li key={`${productIngredient}-${productIndex}`}>
                          {productFlags.severe.length || productFlags.mild.length || productFlags.caution.length || productFlags.check.length
                            ? <AllergenFlagBars ingredient={productIngredient} flags={productFlags} />
                            : productIngredient}
                          <DietaryBadges dietary={productFlags.dietary} />
                        </li>
                      ))}
                    </ul>
                    <p className="text-sm italic">Source: {linkedProduct.source || 'User-entered package label'}.</p>
                  </details>
                </div>
              )}
              <DietaryBadges dietary={flags.dietary} />
              <IngredientWhy flags={flags} />
              <IngredientSuggestions
                name={displayName}
                flags={flags}
                members={members}
                profilesLoaded={profilesLoaded}
                radioName={`ingredient-decision-${recipe.id}-${i}`}
                decision={pendingIngredientDecisions[`${i}:${displayName}`]}
                onChoose={(decision) => chooseIngredientDecision(i, displayName, decision)}
              />
              <ContainedIngredientList items={flags.contained} members={members} profilesLoaded={profilesLoaded} />
            </li>
          );
        })}
      </ul>}
      {!isEditing && Object.keys(pendingIngredientDecisions).length > 0 && (
        <div className="ingredient-review-actions">
          {(recipe.proposals || []).length === 0 && proposalError && <p className="flagged" role="alert">{proposalError}</p>}
          {hasOpenProposal && <p>A proposal is already awaiting votes or application for this recipe.</p>}
          {Object.values(pendingIngredientDecisions).some((decision) => decision.custom && !decision.replacement?.trim())
            && <p className="flagged">Enter a replacement ingredient before submitting the proposal.</p>}
          <button type="button" className="btn btn-primary" onClick={saveIngredientDecisions} disabled={isSaving || hasOpenProposal || Object.values(pendingIngredientDecisions).some((decision) => decision.custom && !decision.replacement?.trim())}>
            {isSaving ? 'Submitting proposal…' : 'Propose selected changes'}
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => setPendingIngredientDecisions({})} disabled={isSaving}>
            Clear selections
          </button>
        </div>
      )}
      {!isEditing && (recipe.proposals || []).length > 0 && (
        <section className="recipe-proposals" aria-label={`Household proposals for ${recipe.name}`}>
          <h5 className="font-bold">Household change proposals</h5>
          <p>Every household member votes. A proposal passes with a majority after everyone has voted.</p>
          {(recipe.proposals || []).map((proposal) => {
            const votes = proposal.votes || [];
            const yesVotes = votes.filter((vote) => vote.approve).length;
            const noVotes = votes.filter((vote) => !vote.approve).length;
            const myVote = votes.find((vote) => vote.email === currentUserEmail);
            const memberName = (email) => members.find((member) => member.email === email)?.name || displayEmailName(email);
          const changeSummary = proposal.changes.map((change) => change.action === 'replace'
            ? `replace ${change.ingredient} with ${change.replacement}`
            : change.action === 'omit' ? `omit ${change.ingredient}` : `keep ${change.ingredient}`).join('; ');
            const proposalDecisions = (recipe.ingredientDecisions || [])
              .filter((decision) => decision.proposalId === proposal.id);
            const proposalRendered = proposal.changes.every((change) => proposalDecisions.some((decision) =>
              decision.ingredient === change.ingredient
              && decision.action === change.action
              && (change.action !== 'replace' || decision.replacement === change.replacement)
            ));
            return (
              <details className="recipe-proposal" key={proposal.id} open={proposal.status !== 'applied' || !proposalRendered}>
                <summary className="recipe-proposal-summary">
                  <strong>{memberName(proposal.proposedBy)}</strong> proposed {changeSummary}
                  {proposal.status === 'applied' && proposalRendered && ' — changes applied'}{proposal.status === 'applied' && !proposalRendered && ' — recipe update needs review'}
                </summary>
                <ul className="list-disc list-inside">
                  {proposal.changes.map((change, index) => (
                    <li key={`${change.index}-${index}`}>
                      {change.action === 'replace'
                        ? `Replace ${change.ingredient} with ${change.replacement}`
                        : change.action === 'omit'
                          ? `Omit ${change.ingredient}`
                          : `Keep ${change.ingredient} and ignore this suggestion`}
                      {change.action === 'replace' && change.custom && (() => {
                        const replacementFlags = getIngredientFlags(change.replacement, { members });
                        return <AllergenFlagBars ingredient={change.replacement} flags={replacementFlags} />;
                      })()}
                    </li>
                  ))}
                </ul>
                <p>Votes: {yesVotes} approve, {noVotes} reject; {votes.length} of {members.length} members voted.</p>
                <ul className="proposal-vote-list">
                  {members.map((member) => {
                    const vote = votes.find((item) => item.email === member.email);
                    return <li key={member.email}>{member.name}: {vote ? (vote.approve ? 'approved' : 'rejected') : 'has not voted'}</li>;
                  })}
                </ul>
                {proposal.status === 'pending' && (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn btn-primary" disabled={isSaving} onClick={() => voteOnProposal(proposal, true)}>
                      {myVote?.approve ? 'Your vote: approve' : 'Approve'}
                    </button>
                    <button type="button" className="btn btn-secondary" disabled={isSaving} onClick={() => voteOnProposal(proposal, false)}>
                      {myVote && !myVote.approve ? 'Your vote: reject' : 'Reject'}
                    </button>
                  </div>
                )}
                {proposal.status === 'approved' && (
                  <div>
                    <p className="proposal-approved">Approved by household vote.</p>
                    <button type="button" className="btn btn-primary" disabled={isSaving} onClick={() => applyApprovedProposal(proposal)}>
                      Apply approved changes
                    </button>
                  </div>
                )}
                {proposal.status === 'rejected' && <p className="proposal-rejected">Rejected by household vote. The recipe was not changed.</p>}
                {proposal.status === 'applied' && proposalRendered && <p className="proposal-approved">Approved changes applied to the recipe.</p>}{proposal.status === 'applied' && !proposalRendered && <p className="flagged" role="alert">The recipe is missing the saved ingredient changes for this proposal.</p>}
              </details>
            );
          })}
          {proposalError && <p className="flagged" role="alert">{proposalError}</p>}
        </section>
      )}
      {!isEditing && (recipe.ingredientDecisions || []).map((decision, index) => (
        <p className="ingredient-review-saved" key={`${decision.ingredient}-${index}`}>
          Reviewed: {decision.ingredient} — {decision.action === 'replace'
            ? `replaced with ${decision.replacement}`
            : decision.action === 'omit' ? 'omitted' : 'kept in the recipe'}.
        </p>
      ))}

      {!isEditing && <div className="mt-2 pt-2 border-t border-[var(--navy)]/10">
        <p className="font-bold text-sm">Nutrition estimate (recipe total)</p>
        <ul className="text-sm list-disc list-outside pl-5">
          <li>
            Sodium: {Number.isFinite(nutrition.sodiumMg)
              ? <><span className="flagged-caution">{formatNutritionAmount(nutrition.sodiumMg)}mg</span>{goalText('Sodium (mg)', nutrition.sodiumMg, 'mg')}</>
              : 'Not recorded'}
          </li>
          <li>Calories: {nutrition.calories === null ? 'Not recorded' : formatNutritionAmount(nutrition.calories)}{goalText('Calories (kcal)', nutrition.calories, ' kcal')}</li>
          <li>Sugar: {nutrition.sugarG === null ? 'Not recorded' : `${formatNutritionAmount(nutrition.sugarG)}g`}{goalText('Sugar (g)', nutrition.sugarG, 'g')}</li>
          <li>Fiber: {nutrition.fiberG === null ? 'Not recorded' : `${formatNutritionAmount(nutrition.fiberG)}g`}{goalText('Fiber (g)', nutrition.fiberG, 'g')}</li>
          <li>Protein: {nutrition.proteinG === null ? 'Not recorded' : `${formatNutritionAmount(nutrition.proteinG)}g`}{goalText('Protein (g)', nutrition.proteinG, 'g')}</li>
          <li>Fat: {nutrition.fatG === null ? 'Not recorded' : `${formatNutritionAmount(nutrition.fatG)}g`}{goalText('Fat (g)', nutrition.fatG, 'g')}</li>
        </ul>
      </div>}

      {!isEditing && (
        <div className="flex flex-wrap gap-2 self-start">
          <button type="button" className="btn btn-primary" onClick={startEditing}>
            Edit recipe
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => onDelete(recipe)}>
            Remove recipe
          </button>
        </div>
      )}
      </div>}
    </article>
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

function ContainedIngredientList({ items, members, profilesLoaded }) {
  if (!items?.length) return null;
  return (
    <ul className="list-disc list-inside ml-4 text-sm">
      {items.map(({ name, flags }, index) => (
        <li key={`${name}-${index}`}>
          Contains {name}
          <AllergenFlagBars ingredient={name} flags={flags} />
          <DietaryBadges dietary={flags.dietary} />
          <IngredientWhy flags={flags} />
          <ContainedIngredientList items={flags.contained} members={members} profilesLoaded={profilesLoaded} />
        </li>
      ))}
    </ul>
  );
}

function IngredientWhy({ flags }) {
  const entry = flags.entry;
  const hasAllergenFlag = flags.severe.length > 0 || flags.mild.length > 0
    || flags.caution.length > 0 || flags.check.length > 0;
  const hasDietaryFlag = flags.dietary.mismatch.length > 0 || flags.dietary.unknown.length > 0;
  if (!hasAllergenFlag && !hasDietaryFlag) return null;

  return (
    <details className="ingredient-why">
      <summary>Why is this flagged?</summary>
      {entry?.what && <p>{entry.what}.</p>}
      {entry?.partOf?.length > 0 && <p>Classified under: {entry.partOf.join(', ')}.</p>}
      {entry?.contains?.length > 0 && <p>Known components: {entry.contains.join(', ')}.</p>}
      {hasAllergenFlag && <p>This ingredient or its listed components match a household allergy or intolerance profile.</p>}
      {flags.check.length > 0 && <p>The label or ingredient source may be too broad to confirm whether the allergen is present.</p>}
      {flags.dietary.mismatch.length > 0 && <p>Known ingredient information conflicts with a household dietary preference.</p>}
      {flags.dietary.unknown.length > 0 && <p>The available ingredient information cannot confirm whether it meets a household dietary preference.</p>}
      {!entry?.what && !entry?.partOf?.length && !entry?.contains?.length
        && <p>There is no more specific ingredient description in the knowledge base. Check the package or full source.</p>}
    </details>
  );
}

function IngredientSuggestions({ name, flags, members, profilesLoaded, radioName, decision, onChoose }) {
  const [customReplacement, setCustomReplacement] = useState(decision?.custom ? decision.replacement : '');
  const flagged = flags.severe.length > 0
    || flags.mild.length > 0
    || flags.caution.length > 0
    || flags.check.length > 0
    || flags.dietary.mismatch.length > 0
    || flags.dietary.unknown.length > 0;
  if (!profilesLoaded || !flagged) return null;

  const substitutionOptions = flags.entry?.substitutions || [];
  const candidates = substitutionOptions
    .filter((candidate) => !candidate.requiresProductLookup && candidate.ingredient)
    .filter((candidate) => !candidate.requiresIntolerance || members.some((member) =>
      member.caution.some((term) => normalizeAllergenTerm(term).includes(candidate.requiresIntolerance))
    ))
    .map((candidate) => ({
      ...candidate,
      flags: getIngredientFlags(candidate.ingredient, { members }),
    }))
    .filter(({ flags: candidateFlags }) => (
      candidateFlags.severe.length === 0
      && candidateFlags.mild.length === 0
      && candidateFlags.caution.length === 0
      && candidateFlags.check.length === 0
      && candidateFlags.dietary.mismatch.length === 0
      && candidateFlags.dietary.unknown.length === 0
    ));

  if (candidates.length === 0
    && flags.severe.length === 0 && flags.mild.length === 0 && flags.caution.length === 0 && flags.check.length === 0
    && flags.dietary.mismatch.length === 0 && flags.dietary.unknown.length === 0) return null;
  return (
    <fieldset className="ingredient-suggestions">
      <legend>Review this ingredient</legend>
      <p>Choose an action, then save your selections to update the shared recipe.</p>
      {candidates.map((candidate) => (
        <label className="ingredient-review-choice" key={candidate.ingredient}>
          <input
            type="radio"
            name={radioName}
            checked={decision?.action === 'replace' && decision.replacement === candidate.ingredient}
            onChange={() => onChoose({ action: 'replace', replacement: candidate.ingredient })}
          />
          <span>Replace with <strong>{candidate.sourceUrl
            ? <a href={candidate.sourceUrl} target="_blank" rel="noreferrer">{candidate.label}</a>
            : candidate.label}</strong></span>
        </label>
      ))}
      <label className="ingredient-review-choice ingredient-custom-choice">
        <input
          type="radio"
          name={radioName}
          checked={decision?.action === 'replace' && decision?.custom === true}
          onChange={() => onChoose({ action: 'replace', replacement: customReplacement.trim(), custom: true })}
        />
        <span>Suggest a different replacement</span>
      </label>
      <input
        className="form-input ingredient-custom-input"
        aria-label={`Custom replacement for ${name}`}
        value={customReplacement}
        onChange={(event) => {
          const replacement = event.target.value;
          setCustomReplacement(replacement);
          if (decision?.custom) onChoose({ action: 'replace', replacement: replacement.trim(), custom: true });
        }}
        maxLength={120}
        placeholder="Type an ingredient or product"
      />
      <label className="ingredient-review-choice">
        <input
          type="radio"
          name={radioName}
          checked={decision?.action === 'omit'}
          onChange={() => onChoose({ action: 'omit' })}
        />
        <span>Omit {name} from this recipe</span>
      </label>
      <label className="ingredient-review-choice">
        <input
          type="radio"
          name={radioName}
          checked={decision?.action === 'ignore'}
          onChange={() => onChoose({ action: 'ignore' })}
        />
        <span>Keep {name} and ignore this suggestion for this recipe</span>
      </label>
      {flags.check.length > 0 && <p>Some ingredients are unknown; verify the source or choose an action above.</p>}
    </fieldset>
  );
}

export function Dashboard({ userName }) {
  const [recipes, setRecipes] = useState([]);
  const [households, setHouseholds] = useState([]);
  const [nutritionRecipeSources, setNutritionRecipeSources] = useState([]);
  const [household, setHousehold] = useState(null);
  const [currentUserEmail, setCurrentUserEmail] = useState('');
  const [flagMembers, setFlagMembers] = useState([]);
  const [rosterLoadState, setRosterLoadState] = useState('loading');
  const [goals, setGoals] = useState([]);
  const [recipeName, setRecipeName] = useState('');
  const [recipeIngredients, setRecipeIngredients] = useState('');
  const [recipeAmounts, setRecipeAmounts] = useState('');
  const [recipeInstructions, setRecipeInstructions] = useState('');
  const [recipePhotoFile, setRecipePhotoFile] = useState(null);
  const [recipePhotoName, setRecipePhotoName] = useState('');
  const recipePhotoInputRef = useRef(null);
  const [recipeError, setRecipeError] = useState('');
  const [isAddingRecipe, setIsAddingRecipe] = useState(false);
  const [activity, setActivity] = useState([]);

  // Load my households and restore the one selected last time.
  useEffect(() => {
    async function load() {
      try {
        const res = await fetch('/api/households');
        if (!res.ok) throw new Error(`Households could not be loaded (${res.status}).`);
        const mine = await res.json();
        setHouseholds(mine);
        if (mine.length === 0) {
          localStorage.removeItem('selectedHouseholdId');
          setRosterLoadState('empty');
          return;
        }
        const savedId = localStorage.getItem('selectedHouseholdId');
        const selected = mine.find((item) => item.id === savedId) || mine[0];
        localStorage.setItem('selectedHouseholdId', selected.id);
        setHousehold(selected);
        const recipesRes = await fetch(`/api/households/${selected.id}/recipes`);
        if (recipesRes.ok) setRecipes(await recipesRes.json());
        const allergensRes = await fetch(`/api/households/${selected.id}/allergens`);
        if (!allergensRes.ok) throw new Error(`Household profiles could not be loaded (${allergensRes.status}).`);
        const memberAllergens = await allergensRes.json();
        const meRes = await fetch('/api/user/me');
        const me = meRes.ok ? await meRes.json() : null;
        if (me?.email) setCurrentUserEmail(me.email);
        setFlagMembers(
          memberAllergens.map((m) => {
            const allergens = Array.isArray(m.allergens) ? m.allergens : [];
            return {
              email: m.email,
              name: m.email === me?.email && userName ? userName : displayMemberName(m.email, m.name),
              severe: allergens
                .filter((a) => a.level === 'Severe allergy')
                .map((a) => a.name),
              mild: allergens
                .filter((a) => a.level === 'Mild allergy')
                .map((a) => a.name),
              caution: allergens
                .filter((a) => a.level === 'Intolerance')
                .map((a) => a.name),
              preferences: allergens
                .filter((a) => a.level === 'Dietary preference')
                .map((a) => a.name),
            };
          })
        );
        setRosterLoadState('loaded');
      } catch (error) {
        console.error('Household roster could not be loaded:', error);
        setRosterLoadState('error');
        // Service unreachable — the board stays empty rather than crashing.
      }
    }
    load();
  }, []);

  useEffect(() => {
    let active = true;
    async function loadNutritionRecipeSources() {
      if (households.length === 0) {
        setNutritionRecipeSources([]);
        return;
      }
      const sources = await Promise.all(households.map(async (item) => {
        try {
          const res = await fetch(`/api/households/${item.id}/recipes`);
          return { id: item.id, name: item.name, recipes: res.ok ? await res.json() : [] };
        } catch {
          return { id: item.id, name: item.name, recipes: [] };
        }
      }));
      if (active) setNutritionRecipeSources(sources);
    }
    loadNutritionRecipeSources();
    const timer = window.setInterval(loadNutritionRecipeSources, 12000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [households]);

  function handleHouseholdSelect(event) {
    const selected = households.find((item) => item.id === event.target.value);
    if (!selected) return;
    localStorage.setItem('selectedHouseholdId', selected.id);
    window.location.reload();
  }

  // Refresh shared recipe proposals so household members see new proposals
  // and votes without needing to reload the whole page. E5 will replace polling
  // with the app's real-time WebSocket notifications.
  useEffect(() => {
    if (!household?.id) return undefined;
    const refreshRecipes = async () => {
      try {
        const res = await fetch(`/api/households/${household.id}/recipes`);
        if (res.ok) setRecipes(await res.json());
        const allergensRes = await fetch(`/api/households/${household.id}/allergens`);
        if (allergensRes.ok) {
          const memberAllergens = await allergensRes.json();
          setFlagMembers(memberAllergens.map((member) => {
            const allergens = Array.isArray(member.allergens) ? member.allergens : [];
            return {
              email: member.email,
              name: member.email === currentUserEmail && userName ? userName : displayMemberName(member.email, member.name),
              severe: allergens.filter((item) => item.level === 'Severe allergy').map((item) => item.name),
              mild: allergens.filter((item) => item.level === 'Mild allergy').map((item) => item.name),
              caution: allergens.filter((item) => item.level === 'Intolerance').map((item) => item.name),
              preferences: allergens.filter((item) => item.level === 'Dietary preference').map((item) => item.name),
            };
          }));
        }
      } catch {
        // Keep the current view if the service is temporarily unavailable.
      }
    };
    const timer = window.setInterval(refreshRecipes, 12000);
    return () => window.clearInterval(timer);
  }, [household?.id, currentUserEmail, userName]);

  // Live updates from other household members appear in the activity feed
  // and refresh this household's recipe board.
  useEffect(() => {
    if (!household?.id) return undefined;

    const handler = async (event) => {
      if (event.type === HouseholdEvent.System) return;
      if (!event.value || event.value.householdId !== household.id) return;

      const texts = {
        [HouseholdEvent.RecipeAdded]: `added a new recipe: ${event.value.name}.`,
        [HouseholdEvent.RecipeDeleted]: `removed the recipe: ${event.value.name}.`,
        [HouseholdEvent.RecipeUpdated]: `updated the recipe: ${event.value.name}.`,
        [HouseholdEvent.AllergensChanged]: 'updated their allergens.',
      };

      if (texts[event.type]) {
        setActivity((prev) => [{ who: event.from, text: texts[event.type] }, ...prev].slice(0, 6));
      }

      if (event.type !== HouseholdEvent.AllergensChanged) {
        try {
          const res = await fetch(`/api/households/${household.id}/recipes`);
          if (res.ok) setRecipes(await res.json());
        } catch (error) {
          console.error('Could not refresh household recipes after a live update:', error);
        }
      }
    };

    HouseholdNotifier.addHandler(handler);
    return () => HouseholdNotifier.removeHandler(handler);
  }, [household?.id]);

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

  async function handleProposeRecipeChanges(recipe, changes) {
    if (!household) return { ok: false, message: 'No household is selected for this recipe.' };
    try {
      const res = await fetch(`/api/households/${household.id}/recipes/${recipe.id}/proposals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changes }),
      });
      const body = await readApiResponse(res);
      if (!res.ok) return { ok: false, message: body.msg || 'Could not submit this proposal.' };
      if (!body.recipe) return { ok: false, message: 'The service did not return a saved proposal. Restart the API service and try again.' };
      setRecipes((current) => current.map((item) => item.id === body.recipe.id ? body.recipe : item));
      setActivity((current) => [{ who: userName || 'You', text: `proposed a change to ${recipe.name}.` }, ...current].slice(0, 6));
      return { ok: true };
    } catch {
      return { ok: false, message: 'Could not reach the API service to submit this proposal. Check that the service is running, then try again.' };
    }
  }

  async function handleVoteOnProposal(recipe, proposalId, approve) {
    if (!household) return { ok: false, message: 'No household is selected for this recipe.' };
    try {
      const res = await fetch(`/api/households/${household.id}/recipes/${recipe.id}/proposals/${proposalId}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approve }),
      });
      const body = await readApiResponse(res);
      if (!res.ok) return { ok: false, message: body.msg || 'Could not save your vote.' };
      if (!body.recipe) return { ok: false, message: 'The service did not return the saved vote. Restart the API service and try again.' };
      setRecipes((current) => current.map((item) => item.id === body.recipe.id ? body.recipe : item));
      setActivity((current) => [{ who: userName || 'You', text: `voted on a change to ${recipe.name}.` }, ...current].slice(0, 6));
      return { ok: true };
    } catch {
      return { ok: false, message: 'Could not reach the API service to save your vote. Check that the service is running, then try again.' };
    }
  }

  async function handleApplyApprovedProposal(recipe, proposal) {
    if (!household) return { ok: false, message: 'No household is selected for this recipe.' };
    const customSafetyFlags = proposal.changes
      .filter((change) => change.action === 'replace' && change.custom)
      .map((change) => ({
        ingredient: change.replacement,
        flags: getIngredientFlags(change.replacement, { members: flagMembers }),
      }))
      .filter(({ flags }) => flags.severe.length > 0 || flags.mild.length > 0
        || flags.caution.length > 0 || flags.check.length > 0
        || flags.dietary.mismatch.length > 0 || flags.dietary.unknown.length > 0);
    if (customSafetyFlags.length > 0) {
      const affected = [...new Set(customSafetyFlags.flatMap(({ flags }) => [
        ...flags.severe, ...flags.mild, ...flags.caution, ...flags.check,
        ...flags.dietary.mismatch, ...flags.dietary.unknown,
      ]))];
      return {
        ok: false,
        message: `The app flags a custom replacement for ${affected.join(', ')}. Review it in Lookup and choose a replacement that clears the household profile checks before applying.`,
      };
    }
    try {
      const byIndex = new Map(proposal.changes.map((change) => [change.index, change]));
      const ingredientAmounts = recipe.ingredients.flatMap((_ingredient, index) => {
        const change = byIndex.get(index);
        return change?.action === 'omit' ? [] : [recipe.ingredientAmounts?.[index] || ''];
      });
      const ingredients = recipe.ingredients.flatMap((ingredient, index) => {
        const change = byIndex.get(index);
        if (!change || change.action === 'ignore') return [ingredient];
        if (change.action === 'omit') return [];
        return [change.replacement];
      });
      if (ingredients.length === 0) return { ok: false, message: 'A recipe must keep at least one ingredient.' };
      const body = {};
      const ingredientListChanged = ingredients.length !== recipe.ingredients.length
        || ingredients.some((ingredient, index) => ingredient !== recipe.ingredients[index]);
      if (ingredientListChanged) {
        const nutritionData = await fetchRecipeNutrition(ingredients, ingredientAmounts);
        body.totals = nutritionData.totals;
      }
      const res = await fetch(`/api/households/${household.id}/recipes/${recipe.id}/proposals/${proposal.id}/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const responseBody = await readApiResponse(res);
      if (!res.ok) return { ok: false, message: responseBody.msg || 'Could not apply the approved changes.' };
      if (!responseBody.id) return { ok: false, message: 'The service did not return the updated recipe. Restart the API service and try again.' };
      setRecipes((current) => current.map((item) => item.id === responseBody.id ? responseBody : item));
      setActivity((current) => [{ who: userName || 'You', text: `applied an approved change to ${recipe.name}.` }, ...current].slice(0, 6));
      return { ok: true };
    } catch (error) {
      return { ok: false, message: error.message || 'Could not apply the approved changes.' };
    }
  }

  async function handleUploadRecipePhoto(recipe, file) {
    if (!household) return { ok: false, message: 'No household is selected for this recipe.' };
    try {
      const form = new FormData();
      form.append('photo', file);
      const res = await fetch(`/api/households/${household.id}/recipes/${recipe.id}/photo`, { method: 'POST', body: form });
      const body = await res.json();
      if (!res.ok) return { ok: false, message: body.msg || 'Could not upload the recipe photo.' };
      setRecipes((current) => current.map((item) => item.id === body.id ? body : item));
      return { ok: true };
    } catch {
      return { ok: false, message: 'Could not upload the recipe photo. Please check your connection.' };
    }
  }

  async function handleRemoveRecipePhoto(recipe) {
    if (!household) return { ok: false, message: 'No household is selected for this recipe.' };
    try {
      const res = await fetch(`/api/households/${household.id}/recipes/${recipe.id}/photo`, { method: 'DELETE' });
      const body = res.status === 204 ? null : await res.json();
      if (!res.ok) return { ok: false, message: body?.msg || 'Could not remove the recipe photo.' };
      setRecipes((current) => current.map((item) => item.id === recipe.id ? body : item));
      return { ok: true };
    } catch {
      return { ok: false, message: 'Could not remove the recipe photo. Please check your connection.' };
    }
  }

  async function handleAddRecipe(e) {
    e.preventDefault();
    const parsedIngredients = parseRecipeDraft(recipeIngredients, recipeAmounts);
    if (!recipeName.trim() || parsedIngredients.ingredients.length === 0) return;
    if (!household) {
      setRecipeError('Create or join a household in your Profile before adding a recipe.');
      return;
    }

    setIsAddingRecipe(true);
    setRecipeError('');
    try {
      const nutritionData = await fetchRecipeNutrition(parsedIngredients.ingredients, parsedIngredients.ingredientAmounts);
      const { totals } = nutritionData;
      const draft = {
        name: recipeName.trim(),
        image: null,
        sodium: totals.sodiumMg,
        calories: totals.calories,
        nutritionDetails: {
          sugarG: totals.sugarG,
          fiberG: totals.fiberG,
          proteinG: totals.proteinG,
          fatG: totals.fatG,
        },
        substitutes: [],
        ingredients: parsedIngredients.ingredients,
        ingredientAmounts: parsedIngredients.ingredientAmounts,
        instructions: recipeInstructions.trim(),
      };
      const res = await fetch(`/api/households/${household.id}/recipes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const responseBody = await res.json();
      if (!res.ok) {
        throw new Error(responseBody.msg || `Could not add the recipe (server returned ${res.status}).`);
      }
      const saved = responseBody;
      setRecipes((prev) => [...prev, saved]);
      if (recipePhotoFile) {
        const photoResult = await handleUploadRecipePhoto(saved, recipePhotoFile);
        if (!photoResult.ok) {
          setRecipeError(`Recipe saved, but the photo could not be uploaded: ${photoResult.message}`);
        }
      }
      setActivity((prev) => [{ who: userName || 'You', text: `added a new recipe: ${saved.name}.` }, ...prev].slice(0, 6));
      if (HouseholdNotifier.socket.readyState === WebSocket.OPEN) {
        HouseholdNotifier.broadcastEvent(userName || 'You', HouseholdEvent.RecipeAdded, {
          householdId: household.id,
          name: saved.name,
        });
      } else {
        console.warn('Recipe was saved, but its live household notification could not be sent because the WebSocket is not connected.');
      }
      setRecipeName('');
      setRecipeIngredients('');
      setRecipeAmounts('');
      setRecipeInstructions('');
      setRecipePhotoFile(null);
      setRecipePhotoName('');
    } catch (error) {
      console.error('Recipe nutrition lookup or add request failed:', error);
      setRecipeError(error.message || 'Could not add the recipe. Please check your connection and try again.');
    } finally {
      setIsAddingRecipe(false);
    }
  }

  async function handleAddRecipeAlternative(sourceRecipe, alternative, versionLabel) {
    if (!household) return { ok: false, message: 'No household is selected for this recipe.' };
    const draft = {
      ...alternative,
      id: undefined,
      familyId: undefined,
      image: null,
      versionLabel,
      alternativeOfId: sourceRecipe.familyId || sourceRecipe.id,
      proposals: [],
      ingredientDecisions: [],
    };
    try {
      const res = await fetch(`/api/households/${household.id}/recipes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      });
      const body = await readApiResponse(res);
      if (!res.ok) return { ok: false, message: body.msg || 'Could not save this alternative.' };
      setRecipes((current) => [...current, body]);
      setActivity((current) => [{ who: userName || 'You', text: `added an alternative for ${sourceRecipe.name}.` }, ...current].slice(0, 6));
      if (HouseholdNotifier.socket.readyState === WebSocket.OPEN) {
        HouseholdNotifier.broadcastEvent(userName || 'You', HouseholdEvent.RecipeAdded, {
          householdId: household.id,
          name: sourceRecipe.name,
        });
      }
      return { ok: true, recipe: body };
    } catch {
      return { ok: false, message: 'Could not reach the API service to save this alternative.' };
    }
  }

  async function handleDeleteRecipe(recipe) {
    if (!household) return;
    try {
      const res = await fetch(`/api/households/${household.id}/recipes/${recipe.id}`, { method: 'DELETE' });
      if (res.ok) {
        setRecipes((prev) => prev.filter((r) => r.id !== recipe.id));
        setActivity((prev) => [{ who: userName || 'You', text: `removed the recipe: ${recipe.name}.` }, ...prev].slice(0, 6));
        if (HouseholdNotifier.socket.readyState === WebSocket.OPEN) {
          HouseholdNotifier.broadcastEvent(userName || 'You', HouseholdEvent.RecipeDeleted, {
            householdId: household.id,
            name: recipe.name,
          });
        } else {
          console.warn('Recipe was deleted, but its live household notification could not be sent because the WebSocket is not connected.');
        }
      }
    } catch {
      // Service unreachable — the recipe stays.
    }
  }

  async function handleSaveRecipe(updatedRecipe) {
    if (!household) {
      return { ok: false, message: 'No household is selected for this recipe.' };
    }

    try {
      const res = await fetch(`/api/households/${household.id}/recipes/${updatedRecipe.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updatedRecipe),
      });
      if (!res.ok) {
        console.error(`Recipe update failed with status ${res.status}.`);
        return { ok: false, message: `Could not save the recipe (server returned ${res.status}). Please try again.` };
      }

      const saved = await res.json();
      setRecipes((prev) => prev.map((recipe) => recipe.id === saved.id ? saved : recipe));
      setActivity((prev) => [{ who: userName || 'You', text: `edited the recipe: ${saved.name}.` }, ...prev].slice(0, 6));
      if (HouseholdNotifier.socket.readyState === WebSocket.OPEN) {
        HouseholdNotifier.broadcastEvent(userName || 'You', HouseholdEvent.RecipeUpdated, {
          householdId: household.id,
          name: saved.name,
        });
      }
      return { ok: true };
    } catch (error) {
      console.error('Recipe update request failed:', error);
      return { ok: false, message: 'Could not save the recipe. Please check your connection and try again.' };
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const sumNutrition = (records, key) => records.reduce((sum, item) => {
    const value = item?.[key];
    return sum + (Number.isFinite(value) ? value : 0);
  }, 0);
  const foodLogNutrition = foodLog
    .filter((entry) => entry.date === today)
    .map((entry) => entry.nutrition || {});
  const nutritionSources = [
    {
      id: 'food-log',
      label: 'Your Food Log',
      nutrition: Object.fromEntries(['sodiumMg', 'calories', 'carbsG', 'sugarG', 'fiberG', 'proteinG', 'fatG']
        .map((key) => [key, sumNutrition(foodLogNutrition, key)])),
    },
    ...nutritionRecipeSources.map((source) => {
      const sourceRecipes = groupRecipeFamilies(source.id === household?.id ? recipes : source.recipes).map((family) =>
        family.versions.find((version) => version.id === family.familyId) || family.versions[0]
      );
      const sourceNutrition = sourceRecipes.map(recipeNutrition);
      return {
        id: source.id,
        label: source.name,
        nutrition: Object.fromEntries(['sodiumMg', 'calories', 'carbsG', 'sugarG', 'fiberG', 'proteinG', 'fatG']
          .map((key) => [key, sumNutrition(sourceNutrition, key)])),
      };
    }),
  ];
  const nutrientTotals = [
    { nutrient: 'Sodium (mg)', label: 'Sodium', key: 'sodiumMg', unit: 'mg' },
    { nutrient: 'Calories (kcal)', label: 'Calories', key: 'calories', unit: ' kcal' },
    { nutrient: 'Carbs (g)', label: 'Carbs', key: 'carbsG', unit: 'g' },
    { nutrient: 'Sugar (g)', label: 'Sugar', key: 'sugarG', unit: 'g' },
    { nutrient: 'Fiber (g)', label: 'Fiber', key: 'fiberG', unit: 'g' },
    { nutrient: 'Protein (g)', label: 'Protein', key: 'proteinG', unit: 'g' },
    { nutrient: 'Fat (g)', label: 'Fat', key: 'fatG', unit: 'g' },
  ];
  const goalRows = nutrientTotals
    .map((n) => ({
      ...n,
      goal: goals.find((g) => g.nutrient === n.nutrient),
      sources: nutritionSources.map((source) => ({
        id: source.id,
        label: source.label,
        amount: source.nutrition[n.key] || 0,
      })),
      total: nutritionSources.reduce((sum, source) => sum + (source.nutrition[n.key] || 0), 0),
    }))
    .filter((n) => n.goal);
  const fmt = (n) => Number(n.toFixed(1)).toLocaleString('en-US');

  return (
    <main className="dashboard-page flex-1 max-w-5xl mx-auto w-full p-4 md:p-8 flex flex-col gap-8">
      <div className="dashboard-heading">
        <h2 className="sticker-title text-xl md:text-2xl">Household Dashboard</h2>
        <p className="household-label">Household: <span id="household-name">{household ? household.name : 'None yet — create or join one in your Profile'}</span></p>
        {households.length > 1 && (
          <label className="flex flex-col gap-1 max-w-sm">
            <span className="font-bold">Viewing household</span>
            <select className="form-input" value={household?.id || ''} onChange={handleHouseholdSelect}>
              {households.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {household && (
        <section className="card flex flex-col gap-3" aria-labelledby="household-safety-heading">
          <h3 id="household-safety-heading" className="text-lg font-bold">Household safety profiles</h3>
          {rosterLoadState === 'loading' && <p role="status">Loading member profiles…</p>}
          {rosterLoadState === 'error' && (
            <p role="status">Household profiles could not be loaded. Safety checks may be incomplete.</p>
          )}
          {rosterLoadState === 'loaded' && flagMembers.length === 0 && (
            <p>No household member profiles are available.</p>
          )}
          {rosterLoadState === 'loaded' && flagMembers.length > 0 && (
            <ul className="household-profile-grid">
              {flagMembers.map((member) => (
                <li className="household-profile-card" key={member.email}>
                  <h4 className="font-bold member-name-pill">{member.name}</h4>
                  {member.severe.length + member.mild.length + member.caution.length + member.preferences.length > 0 ? (
                    <dl className="household-profile-details">
                      {member.severe.length > 0 && (
                        <div>
                          <dt><span className="flagged">Severe allergies</span></dt>
                          <dd>{formatProfileTerms(member.severe).join(', ')}</dd>
                        </div>
                      )}
                      {member.mild.length > 0 && (
                        <div>
                          <dt><span className="flagged-mild">Mild allergies</span></dt>
                          <dd>{formatProfileTerms(member.mild).join(', ')}</dd>
                        </div>
                      )}
                      {member.caution.length > 0 && (
                        <div>
                          <dt><span className="flagged-caution">Intolerances</span></dt>
                          <dd>{formatProfileTerms(member.caution).join(', ')}</dd>
                        </div>
                      )}
                      {member.preferences.length > 0 && (
                        <div>
                          <dt><span className="flagged-dietary">Dietary preferences</span></dt>
                          <dd>{formatProfileTerms(member.preferences).join(', ')}</dd>
                        </div>
                      )}
                    </dl>
                  ) : (
                    <p className="no-allergens-recorded">No allergens recorded</p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="flex flex-col gap-4">
        <h3 className="text-lg font-bold">Recipes{household ? ` in ${household.name}` : ''}</h3>

        <div className="recipe-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {groupRecipeFamilies(recipes).map((family) => (
            <RecipeCard
              key={family.familyId}
              versions={family.versions}
              householdName={household?.name}
              members={flagMembers}
              profilesLoaded={rosterLoadState === 'loaded'}
              goals={goals}
              currentUserEmail={currentUserEmail}
              currentUserName={userName}
              onDelete={handleDeleteRecipe}
              onSave={handleSaveRecipe}
              onAddAlternative={handleAddRecipeAlternative}
              onPropose={handleProposeRecipeChanges}
              onVoteProposal={handleVoteOnProposal}
              onApplyProposal={handleApplyApprovedProposal}
              onUploadPhoto={handleUploadRecipePhoto}
              onRemovePhoto={handleRemoveRecipePhoto}
            />
          ))}

        </div>
      </section>

      <section className="recipe-add-section flex flex-col gap-4">
        <h3 className="text-lg font-bold">Add a recipe</h3>
        <article className="card recipe-add-card flex flex-col gap-3">
          <h4 className="font-bold">Add a recipe to {household?.name || 'a household'}</h4>
          <form className="flex flex-col gap-2" onSubmit={handleAddRecipe}>
            <div className="flex flex-col gap-1">
              <label htmlFor="recipe-name">Recipe name</label>
              <input
                type="text"
                id="recipe-name"
                name="recipeName"
                placeholder="e.g. Tacos"
                className="form-input"
                required
                value={recipeName}
                onChange={(e) => setRecipeName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="recipe-ingredients">Ingredients (one per line)</label>
              <textarea
                id="recipe-ingredients"
                name="recipeIngredients"
                placeholder={'milk\neggs\nsalt'}
                required
                className="form-input"
                value={recipeIngredients}
                onChange={(e) => setRecipeIngredients(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="recipe-amounts">Amounts</label>
              <textarea
                id="recipe-amounts"
                name="recipeAmounts"
                placeholder={'1 cup\n2\nto taste'}
                className="form-input"
                value={recipeAmounts}
                onChange={(e) => setRecipeAmounts(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor="recipe-instructions">Steps</label>
              <textarea
                id="recipe-instructions"
                name="recipeInstructions"
                placeholder="Write the cooking steps, one per line."
                rows={5}
                className="form-input"
                value={recipeInstructions}
                onChange={(event) => setRecipeInstructions(event.target.value)}
              />
            </div>
            <div className="recipe-photo-control">
              <input
                ref={recipePhotoInputRef}
                id="add-recipe-photo"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0] || null;
                  setRecipePhotoFile(file);
                  setRecipePhotoName(file?.name || '');
                }}
                disabled={isAddingRecipe}
              />
              <button type="button" className="btn btn-secondary self-start" onClick={() => recipePhotoInputRef.current?.click()} disabled={isAddingRecipe}>
                Add photo
              </button>
              {recipePhotoName && <span className="text-sm">{recipePhotoName}</span>}
            </div>
            {recipeError && <p className="flagged" role="alert">{recipeError}</p>}
            <button type="submit" className="btn btn-primary self-start" disabled={isAddingRecipe}>
              {isAddingRecipe ? 'Checking…' : 'Check for allergens'}
            </button>
          </form>
        </article>
      </section>

      <section className="card goal-card flex flex-col gap-4">
        <h3 className="text-lg font-bold">Today's Nutrition{userName ? ` — ${userName}` : ''}</h3>
        {goalRows.map((row) => {
            const amount = Number(row.goal.amount);
            const remaining = Math.max(amount - row.total, 0);
            const over = Math.max(row.total - amount, 0);
            const scale = Math.max(amount, row.total, 0);
            const totalPercent = scale > 0 ? Math.min(100, row.total / scale * 100) : 0;
            const goalPercent = scale > 0 ? Math.min(100, amount / scale * 100) : 100;
            const isLimit = row.goal.goalType === 'Maximum limit per day';
            return (
              <div key={row.nutrient} className="flex flex-col gap-1">
                <p>
                  {row.label}: <span className="flagged-caution">{fmt(row.total)}{row.unit}</span> of your {fmt(amount)}{row.unit}/day {isLimit ? 'limit' : 'goal'}
                </p>
                <div
                  className="goal-track"
                  role="progressbar"
                  aria-label={`${row.label} daily ${isLimit ? 'limit' : 'goal'}`}
                  aria-valuemin={0}
                  aria-valuemax={scale}
                  aria-valuenow={Math.min(row.total, scale)}
                  aria-valuetext={`${fmt(row.total)} of ${fmt(amount)}${row.unit}`}
                >
                  <div className="goal-segments" aria-hidden="true">
                    {row.sources.map((source, index) => (
                      <div
                        className="goal-segment"
                        key={source.id}
                        style={{
                          width: `${scale > 0 ? Math.min(100, source.amount / scale * 100) : 0}%`,
                          backgroundColor: nutritionSourceColors[index % nutritionSourceColors.length],
                        }}
                      />
                    ))}
                  </div>
                  {over > 0 && (
                    <div
                      className="goal-overrun"
                      aria-hidden="true"
                      style={{ left: `${goalPercent}%`, width: `${Math.max(totalPercent - goalPercent, 0)}%` }}
                    />
                  )}
                  <div className="goal-marker" aria-hidden="true" style={{ left: `${goalPercent}%` }} />
                </div>
                <ul className="nutrition-source-legend" aria-label={`${row.label} sources`}>
                  {row.sources.map((source, index) => (
                    <li key={source.id}>
                      <span className="nutrition-source-swatch" style={{ backgroundColor: nutritionSourceColors[index % nutritionSourceColors.length] }} aria-hidden="true" />
                      <span>{source.label}: {fmt(source.amount)}{row.unit}</span>
                    </li>
                  ))}
                </ul>
                <p className="substitute">
                  {isLimit
                    ? over > 0
                      ? `Over by ${fmt(over)}${row.unit}.`
                      : remaining > 0
                        ? `${fmt(remaining)}${row.unit} remaining today.`
                        : "At today's limit."
                    : remaining > 0
                      ? `Still needs ${fmt(remaining)}${row.unit} more today to meet the goal.`
                      : 'Goal met for today.'}
                </p>
              </div>
            );
          })}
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
