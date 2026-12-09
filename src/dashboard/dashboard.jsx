import React, { useState, useEffect } from 'react';
import { getIngredientFlags, normalizeAllergenTerm } from '../shared/ingredientKnowledge';
import { HouseholdEvent, HouseholdNotifier } from '../shared/householdNotifier';

// A recipe's nutrition: stored values win, anything missing is
// computed from its ingredient list. Nobody types fiber grams
// for a recipe by hand.
function recipeNutrition(r) {
  const details = r.nutritionDetails || {};
  return {
    sodiumMg: r.sodium ?? null,
    calories: r.calories ?? null,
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

async function fetchRecipeNutrition(ingredients) {
  const res = await fetch('/api/food/recipe-nutrition', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ingredients }),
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

function parseIngredientDraft(text) {
  const lines = String(text || '').split('\n').map((line) => line.trim()).filter(Boolean);
  const parsed = lines.map((line) => {
    const divider = line.indexOf('|');
    if (divider < 0) return { amount: '', ingredient: line };
    return {
      amount: line.slice(0, divider).trim(),
      ingredient: line.slice(divider + 1).trim(),
    };
  }).filter((line) => line.ingredient);
  return {
    ingredients: parsed.map((line) => line.ingredient),
    ingredientAmounts: parsed.map((line) => line.amount),
  };
}

function recipeIngredientDraft(recipe) {
  return (recipe.ingredients || []).map((ingredient, index) => {
    const amount = recipe.ingredientAmounts?.[index];
    return amount ? `${amount} | ${ingredient}` : ingredient;
  }).join('\n');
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

function RecipeCard({ versions, householdName, householdCode, members, profilesLoaded, goals, currentUserEmail, onDelete, onSave, onAddAlternative, onPropose, onVoteProposal, onApplyProposal, onUploadPhoto, onRemovePhoto }) {
  const [selectedVersionId, setSelectedVersionId] = useState(versions[0]?.id || '');
  const recipe = versions.find((version) => version.id === selectedVersionId) || versions[0];
  const [isExpanded, setIsExpanded] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(recipe.name);
  const [editIngredients, setEditIngredients] = useState(recipeIngredientDraft(recipe));
  const [editInstructions, setEditInstructions] = useState(recipe.instructions || '');
  const [alternativeLabel, setAlternativeLabel] = useState('Alternative version');
  const [editForMemberEmail, setEditForMemberEmail] = useState(recipe.forMemberEmail || '');
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [pendingIngredientDecisions, setPendingIngredientDecisions] = useState({});
  const [proposalError, setProposalError] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMessage, setPhotoMessage] = useState('');
  const nutrition = recipeNutrition(recipe);
  const hasOpenProposal = (recipe.proposals || []).some((proposal) => ['pending', 'approved'].includes(proposal.status));

  async function prepareEditedRecipe() {
    const name = editName.trim();
    const { ingredients, ingredientAmounts } = parseIngredientDraft(editIngredients);
    if (!name || ingredients.length === 0) throw new Error('Add a recipe name and at least one ingredient.');

    const nutritionData = await fetchRecipeNutrition(ingredients);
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
      forMemberEmail: editForMemberEmail || null,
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
      if (saveAsAlternative && !editInstructions.trim()) {
        throw new Error('Add cooking steps before saving an alternative recipe.');
      }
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
    setEditInstructions(recipe.instructions || '');
    setAlternativeLabel('Alternative version');
    setEditForMemberEmail(recipe.forMemberEmail || '');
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
          {householdName && <p className="text-xs font-bold">Household: {householdName}{householdCode ? ` · invite ${householdCode}` : ''}</p>}
          <h4 className="font-bold">{recipe.name}</h4>
          {!isEditing && (
            <p className="text-sm italic">
              For: {recipe.forMemberEmail
                ? members.find((member) => member.email === recipe.forMemberEmail)?.name || recipe.forMemberEmail
                : Object.prototype.hasOwnProperty.call(recipe, 'forMemberEmail') ? 'Everyone in this household' : 'Not specified'}
              {' · '}Added by: {recipe.createdBy
                ? members.find((member) => member.email === recipe.createdBy)?.name || recipe.createdBy
                : 'not recorded'}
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
            <label htmlFor={`recipe-ingredients-${recipe.id}`}>Ingredients (optional amount, then |, then ingredient)</label>
            <textarea
              id={`recipe-ingredients-${recipe.id}`}
              className="form-input"
              value={editIngredients}
              onChange={(e) => setEditIngredients(e.target.value)}
              placeholder={'1 cup | milk\n2 | eggs\n| salt to taste'}
              required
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
          <div className="flex flex-col gap-1">
            <label htmlFor={`recipe-for-${recipe.id}`}>Recipe intended for</label>
            <select
              id={`recipe-for-${recipe.id}`}
              className="form-input"
              value={editForMemberEmail}
              onChange={(event) => setEditForMemberEmail(event.target.value)}
            >
              <option value="">Everyone in this household</option>
              {members.map((member) => (
                <option key={member.email} value={member.email}>{member.name}</option>
              ))}
            </select>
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
      {!isEditing && recipe.instructions && (
        <section className="recipe-instructions" aria-label={`Steps for ${recipe.name}`}>
          <h5 className="font-bold">Steps</h5>
          <ol className="list-decimal list-outside pl-5">
            {recipe.instructions.split('\n').map((step) => step.trim()).filter(Boolean).map((step, index) => <li key={index}>{step}</li>)}
          </ol>
        </section>
      )}
      {!isEditing && !recipe.instructions && <p className="nutrition-basis">Steps haven’t been added to this older recipe yet.</p>}
      {recipe.image && <img src={recipe.image} alt={recipe.name} className="recipe-photo-preview rounded w-full max-h-96 object-contain bg-white" />}
      {!isEditing && <div className="recipe-photo-control">
        <label htmlFor={`recipe-photo-${recipe.id}`} className="font-bold">Recipe photo</label>
        <input
          id={`recipe-photo-${recipe.id}`}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={handlePhotoChange}
          disabled={photoBusy}
        />
        <p className="text-sm">JPEG, PNG, or WebP; up to 2 MB.</p>
        {recipe.image && <button type="button" className="btn btn-secondary self-start" onClick={handlePhotoRemove} disabled={photoBusy}>Remove photo</button>}
        {photoMessage && <p role="status">{photoMessage}</p>}
      </div>}
      {!isEditing && <ul className="list-disc list-inside">
        {recipe.ingredients.map((name, i) => {
          const flags = getIngredientFlags(name, { members });
          const linkedProduct = recipe.ingredientProducts?.[i] || null;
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
          const substituteSources = (recipe.ingredientDecisions || [])
            .filter((decision) => decision.action === 'replace' && decision.replacement === name)
            .map((decision) => decision.ingredient);
          const severeFor = flags.severe.join(', ');
          const mildFor = flags.mild.join(', ');
          const cautionFor = flags.caution.join(', ');
          const checkFor = flags.check.join(', ');

          return (
            <li key={i}>
              {recipe.ingredientAmounts?.[i] && <strong>{recipe.ingredientAmounts[i]} </strong>}
              {flags.severe.length > 0 ? (
                <span className="flagged">{name}</span>
              ) : flags.mild.length > 0 ? (
                <span className="flagged-caution">{name}</span>
              ) : flags.caution.length > 0 ? (
                <span className="flagged-caution">{name}</span>
              ) : flags.check.length > 0 ? (
                <span className="check-source">{name}</span>
              ) : (
                name
              )}
              {substituteSources.map((source) => (
                <span className="substitute-indicator" key={`${source}-${i}`}>Substitute for {source}</span>
              ))}
              {severeFor && <> &mdash; severe allergy ({severeFor})</>}
              {mildFor && <> &mdash; mild allergy ({mildFor})</>}
              {cautionFor && <> &mdash; intolerance ({cautionFor})</>}
              {checkFor && <> &mdash; may hide allergens ({checkFor})</>}
              {linkedProduct && (
                <div className="linked-product-check mt-2 p-2 rounded border border-[var(--navy)]/15">
                  <p>
                    Package linked: <strong>{linkedProduct.brand ? `${linkedProduct.brand} — ` : ''}{linkedProduct.name}</strong>
                    {linkedProduct.upc ? ` (UPC ${linkedProduct.upc})` : ''}
                  </p>
                  {profilesLoaded ? (
                    <>
                      {productSevere.length > 0 && <p className="flagged">Package label: severe allergy for {productSevere.join(', ')}.</p>}
                      {productMild.length > 0 && <p className="flagged-caution">Package label: mild allergy for {productMild.join(', ')}.</p>}
                      {productCaution.length > 0 && <p className="flagged-caution">Package label: intolerance for {productCaution.join(', ')}.</p>}
                      {productCheck.length > 0 && <p className="check-source">Package label needs review for {productCheck.join(', ')}.</p>}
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
                          {productFlags.severe.length > 0
                            ? <span className="flagged">{productIngredient} — severe allergy ({productFlags.severe.join(', ')})</span>
                            : productFlags.mild.length > 0
                              ? <span className="flagged-caution">{productIngredient} — mild allergy ({productFlags.mild.join(', ')})</span>
                              : productFlags.caution.length > 0
                                ? <span className="flagged-caution">{productIngredient} — intolerance ({productFlags.caution.join(', ')})</span>
                                : productFlags.check.length > 0
                                  ? <span className="check-source">{productIngredient} — may hide allergens ({productFlags.check.join(', ')})</span>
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
                name={name}
                flags={flags}
                members={members}
                profilesLoaded={profilesLoaded}
                radioName={`ingredient-decision-${recipe.id}-${i}`}
                decision={pendingIngredientDecisions[`${i}:${name}`]}
                onChoose={(decision) => chooseIngredientDecision(i, name, decision)}
              />
              <ContainedIngredientList items={flags.contained} members={members} profilesLoaded={profilesLoaded} />
            </li>
          );
        })}
      </ul>}
      {!isEditing && recipe.substitutes.map((text, i) => (
        <p key={i} className="substitute">{text}</p>
      ))}
      {!isEditing && Object.keys(pendingIngredientDecisions).length > 0 && (
        <div className="ingredient-review-actions">
          {(recipe.proposals || []).length === 0 && proposalError && <p className="flagged" role="alert">{proposalError}</p>}
          {hasOpenProposal && <p>A proposal is already awaiting votes or application for this recipe.</p>}
          {Object.values(pendingIngredientDecisions).some((decision) => decision.custom && !decision.replacement?.trim())
            && <p className="substitution-safety-note">Enter a replacement ingredient before submitting the custom suggestion.</p>}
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
            const memberName = (email) => members.find((member) => member.email === email)?.name || email;
            return (
              <article className="recipe-proposal" key={proposal.id}>
                <p><strong>{memberName(proposal.proposedBy)}</strong> proposed:</p>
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
                        const riskNames = [...new Set([
                          ...replacementFlags.severe,
                          ...replacementFlags.mild,
                          ...replacementFlags.caution,
                          ...replacementFlags.check,
                          ...replacementFlags.dietary.mismatch,
                          ...replacementFlags.dietary.unknown,
                        ])];
                        return <p className="substitution-safety-note">Custom replacement; it is not an app-verified safe substitute. Check the complete product label and household profiles before applying.{riskNames.length > 0 ? ` The app also flags it for: ${riskNames.join(', ')}.` : ''}</p>;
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
                {proposal.status === 'applied' && <p className="proposal-approved">Approved changes applied to the recipe.</p>}
              </article>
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
        <p className="nutrition-basis">This rough estimate assumes 100 g per ingredient line; listed amounts are saved for cooking but aren’t included in the calculation.</p>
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
      {items.map(({ name, possible, flags }, index) => (
        <li key={`${name}-${index}`}>
          {possible ? 'May contain' : 'Contains'} {name}
          {flags.severe.length > 0 && ` — ${possible ? 'severe cross-contact risk' : 'severe allergy'} (${flags.severe.join(', ')})`}
          {flags.mild.length > 0 && ` — mild allergy (${flags.mild.join(', ')})`}
          {flags.caution.length > 0 && ` — ${possible ? 'cross-contact caution' : 'intolerance'} (${flags.caution.join(', ')})`}
          {flags.check.length > 0 && ` — may hide allergens (${flags.check.join(', ')})`}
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
      {entry?.mayContain?.length > 0 && <p>May contain: {entry.mayContain.join(', ')}.</p>}
      {hasAllergenFlag && <p>This ingredient or its listed components match a household allergy or intolerance profile.</p>}
      {flags.check.length > 0 && <p>The label or ingredient source may be too broad to confirm whether the allergen is present.</p>}
      {flags.dietary.mismatch.length > 0 && <p>Known ingredient information conflicts with a household dietary preference.</p>}
      {flags.dietary.unknown.length > 0 && <p>The available ingredient information cannot confirm whether it meets a household dietary preference.</p>}
      {!entry?.what && !entry?.partOf?.length && !entry?.contains?.length && !entry?.mayContain?.length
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
  const reviewOptions = substitutionOptions.filter((candidate) => candidate.requiresProductLookup);
  const unavailableOptions = substitutionOptions.filter((candidate) => candidate.notForAllergy
    && members.some((member) => [...member.severe, ...member.mild].some((term) =>
      normalizeAllergenTerm(term) === candidate.notForAllergy
    )));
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
      {flags.entry?.substitutionNote && (
        <p className="substitution-safety-note">
          {flags.entry.substitutionNote}{' '}
          {flags.entry.substitutionSourceUrl && <a href={flags.entry.substitutionSourceUrl} target="_blank" rel="noreferrer">Source</a>}
        </p>
      )}
      {unavailableOptions.map((candidate) => (
        <p className="substitution-safety-note" key={candidate.label}>
          {candidate.unavailableMessage}{' '}
          {(candidate.allergySourceUrl || candidate.sourceUrl) && <a href={candidate.allergySourceUrl || candidate.sourceUrl} target="_blank" rel="noreferrer">Source</a>}
        </p>
      ))}
      {candidates.map((candidate) => (
        <label className="ingredient-review-choice" key={candidate.ingredient}>
          <input
            type="radio"
            name={radioName}
            checked={decision?.action === 'replace' && decision.replacement === candidate.ingredient}
            onChange={() => onChoose({ action: 'replace', replacement: candidate.ingredient })}
          />
          <span>Replace with <strong>{candidate.label}</strong>{candidate.sourceUrl && <> (<a href={candidate.sourceUrl} target="_blank" rel="noreferrer">guidance</a>)</>}</span>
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
      <p className="substitution-safety-note">Custom suggestions aren’t verified by the app. Household members should check allergy profiles and the full product label before approving or applying one.</p>
      {reviewOptions.map((candidate) => (
        <p key={candidate.label}>Possible replacement to check in Lookup: <strong>{candidate.label}</strong>. The exact product needs a household ingredient check.</p>
      ))}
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
      {candidates.length > 0 && <p>Suggestions are checked against known household profile terms. Check the exact package label before using a product.</p>}
      {flags.check.length > 0 && <p>Some ingredients are unknown; verify the source or choose an action above.</p>}
    </fieldset>
  );
}

export function Dashboard({ userName }) {
  const [recipes, setRecipes] = useState([]);
  const [households, setHouseholds] = useState([]);
  const [household, setHousehold] = useState(null);
  const [currentUserEmail, setCurrentUserEmail] = useState('');
  const [householdAlerts, setHouseholdAlerts] = useState([]);
  const [flagMembers, setFlagMembers] = useState([]);
  const [rosterLoadState, setRosterLoadState] = useState('loading');
  const [goals, setGoals] = useState([]);
  const [recipeName, setRecipeName] = useState('');
  const [recipeIngredients, setRecipeIngredients] = useState('');
  const [recipeInstructions, setRecipeInstructions] = useState('');
  const [recipeForMemberEmail, setRecipeForMemberEmail] = useState('');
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
        const alertsRes = await fetch(`/api/households/${selected.id}/alerts`);
        if (alertsRes.ok) setHouseholdAlerts(await alertsRes.json());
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
              name: me && m.email === me.email && userName ? userName : m.name || m.email,
              severe: allergens
                .filter((a) => a.level === 'Severe allergy')
                .map((a) => a.name),
              mild: allergens
                .filter((a) => a.level === 'Mild allergy')
                .map((a) => a.name),
              caution: allergens
                .filter((a) => a.level === 'Intolerance')
                .map((a) => a.name),
              mayContainLevel: m.mayContainLevel || 'Severe allergy',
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
        const alertsRes = await fetch(`/api/households/${household.id}/alerts`);
        if (alertsRes.ok) setHouseholdAlerts(await alertsRes.json());
        const allergensRes = await fetch(`/api/households/${household.id}/allergens`);
        if (allergensRes.ok) {
          const memberAllergens = await allergensRes.json();
          setFlagMembers(memberAllergens.map((member) => {
            const allergens = Array.isArray(member.allergens) ? member.allergens : [];
            return {
              email: member.email,
              name: member.email === currentUserEmail && userName ? userName : member.name || member.email,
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

  async function markHouseholdAlertRead(alertId) {
    if (!household) return;
    try {
      const res = await fetch(`/api/households/${household.id}/alerts/${alertId}/read`, { method: 'POST' });
      if (!res.ok) return;
      setHouseholdAlerts((current) => current.map((alert) => alert.id === alertId ? { ...alert, read: true } : alert));
    } catch {
      // Keep it unread in the UI if the service cannot save the read state.
    }
  }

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
        const nutritionData = await fetchRecipeNutrition(ingredients);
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
    const parsedIngredients = parseIngredientDraft(recipeIngredients);
    if (!recipeName.trim() || parsedIngredients.ingredients.length === 0 || !recipeInstructions.trim()) return;
    if (!household) {
      setRecipeError('Create or join a household in your Profile before adding a recipe.');
      return;
    }

    setIsAddingRecipe(true);
    setRecipeError('');
    try {
      const nutritionData = await fetchRecipeNutrition(parsedIngredients.ingredients);
      const { totals } = nutritionData;
      const draft = {
        name: recipeName.trim(),
        forMemberEmail: recipeForMemberEmail || null,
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
      setRecipeInstructions('');
      setRecipeForMemberEmail('');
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
  const originalRecipes = groupRecipeFamilies(recipes).map((family) =>
    family.versions.find((version) => version.id === family.familyId) || family.versions[0]
  );
  const allNutrition = [
    ...originalRecipes.map((r) => recipeNutrition(r)),
    ...foodLog.filter((f) => f.date === today).map((f) => f.nutrition),
  ];
  const hasUnrecordedRecipeNutrition = originalRecipes.some((recipe) =>
    Object.values(recipeNutrition(recipe)).some((value) => !Number.isFinite(value))
  );
  const sum = (key) => allNutrition.reduce((s, n) => s + (Number.isFinite(n[key]) ? n[key] : 0), 0);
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
    <main className="dashboard-page flex-1 max-w-5xl mx-auto w-full p-4 md:p-8 flex flex-col gap-8">
      <div className="dashboard-heading">
        <h2 className="sticker-title text-xl md:text-2xl">Household Dashboard</h2>
        <p className="household-label">Household: <span id="household-name">{household ? household.name : 'None yet — create or join one in your Profile'}</span></p>
        {households.length > 1 && (
          <label className="flex flex-col gap-1 max-w-sm">
            <span className="font-bold">Viewing household</span>
            <select className="form-input" value={household?.id || ''} onChange={handleHouseholdSelect}>
              {households.map((item) => (
                <option key={item.id} value={item.id}>{item.name}{item.code ? ` · invite ${item.code}` : ''}</option>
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
                  <h4 className="font-bold">{member.name}</h4>
                  <dl className="household-profile-details">
                    <div>
                      <dt><span className="flagged">Severe allergies</span></dt>
                      <dd>{member.severe.length > 0 ? member.severe.join(', ') : 'None listed'}</dd>
                    </div>
                    <div>
                      <dt><span className="flagged-caution">Mild allergies</span></dt>
                      <dd>{member.mild.length > 0 ? member.mild.join(', ') : 'None listed'}</dd>
                    </div>
                    <div>
                      <dt><span className="flagged-caution">Intolerances</span></dt>
                      <dd>{member.caution.length > 0 ? member.caution.join(', ') : 'None listed'}</dd>
                    </div>
                    <div>
                      <dt><span className="flagged-dietary">Dietary preferences</span></dt>
                      <dd>{member.preferences.length > 0 ? member.preferences.join(', ') : 'None listed'}</dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {household && (
        <section className="household-alerts" aria-labelledby="household-alerts-heading">
          <h3 id="household-alerts-heading" className="text-lg font-bold">
            Safety profile alerts{householdAlerts.some((alert) => !alert.read)
              ? ` (${householdAlerts.filter((alert) => !alert.read).length} unread)`
              : ''}
          </h3>
          <p>Allergy and restriction changes can affect household recipe and Lookup flags.</p>
          {householdAlerts.length === 0 ? (
            <p>No recent household profile changes.</p>
          ) : (
            <ul className="household-alert-list">
              {householdAlerts.map((alert) => {
                const actor = flagMembers.find((member) => member.email === alert.actorEmail)?.name || alert.actorEmail;
                return (
                  <li className={alert.read ? 'household-alert-read' : 'household-alert-unread'} key={alert.id}>
                    <div>
                      <strong>{actor}</strong> updated their allergy or restriction profile.
                      <ul className="list-disc list-inside">
                        {alert.changes.map((change, index) => (
                          <li key={`${change.name}-${index}`}>
                            {change.action === 'added'
                              ? `Added ${change.level?.toLowerCase() || 'restriction'}: ${change.name}`
                              : change.action === 'removed'
                                ? `Removed ${change.level?.toLowerCase() || 'restriction'}: ${change.name}`
                                : `Changed ${change.previousName}${change.previousLevel ? ` (${change.previousLevel.toLowerCase()})` : ''} to ${change.name} (${change.level?.toLowerCase() || 'updated'})`}
                          </li>
                        ))}
                      </ul>
                      <time dateTime={alert.createdAt}>{new Date(alert.createdAt).toLocaleString()}</time>
                    </div>
                    {!alert.read && (
                      <button type="button" className="btn btn-secondary" onClick={() => markHouseholdAlertRead(alert.id)}>
                        Mark read
                      </button>
                    )}
                  </li>
                );
              })}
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
              householdCode={household?.code}
              members={flagMembers}
              profilesLoaded={rosterLoadState === 'loaded'}
              goals={goals}
              currentUserEmail={currentUserEmail}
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

          <article className="card flex flex-col gap-3">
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
                <label htmlFor="recipe-ingredients">Ingredients (optional amount, then |, then ingredient)</label>
                <textarea
                  id="recipe-ingredients"
                  name="recipeIngredients"
                  placeholder={'One per line: amount | ingredient\n1 cup | milk\n2 | eggs\n| salt to taste'}
                  required
                  className="form-input"
                  value={recipeIngredients}
                  onChange={(e) => setRecipeIngredients(e.target.value)}
                ></textarea>
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="recipe-instructions">Steps</label>
                <textarea
                  id="recipe-instructions"
                  name="recipeInstructions"
                  placeholder="Write the cooking steps, one per line."
                  required
                  rows={5}
                  className="form-input"
                  value={recipeInstructions}
                  onChange={(event) => setRecipeInstructions(event.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="recipe-for-member">Recipe intended for</label>
                <select
                  id="recipe-for-member"
                  className="form-input"
                  value={recipeForMemberEmail}
                  onChange={(e) => setRecipeForMemberEmail(e.target.value)}
                >
                  <option value="">Everyone in this household</option>
                  {flagMembers.map((member) => (
                    <option key={member.email} value={member.email}>{member.name}</option>
                  ))}
                </select>
              </div>
              {recipeError && <p className="flagged" role="alert">{recipeError}</p>}
              <button type="submit" className="btn btn-primary self-start" disabled={isAddingRecipe}>
                {isAddingRecipe ? 'Checking…' : 'Check for allergens'}
              </button>
            </form>
          </article>
        </div>
      </section>

      <section className="card goal-card flex flex-col gap-4">
        <h3 className="text-lg font-bold">Today's Nutrition{userName ? ` — ${userName}` : ''}</h3>
        <p className="nutrition-basis">Recipe estimates assume 100 g per ingredient line and do not use the entered cooking amounts; food log entries use saved nutrition values.</p>
        {hasUnrecordedRecipeNutrition && (
          <p className="nutrition-basis">Some saved recipes have no stored nutrition values; daily totals include recorded values only.</p>
        )}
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
                <div
                  className="goal-track"
                  role="progressbar"
                  aria-label={`${row.label} daily ${isLimit ? 'limit' : 'goal'}`}
                  aria-valuemin={0}
                  aria-valuemax={amount}
                  aria-valuenow={Math.min(row.total, amount)}
                  aria-valuetext={`${fmt(row.total)} of ${fmt(amount)}${row.unit}`}
                >
                  <div
                    className={`goal-fill${isLimit && over > 0 ? ' is-over' : ''}`}
                    style={{ width: `${pct}%` }}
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
