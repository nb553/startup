import React from 'react';

export function AllergenFlagBars({ ingredient, flags }) {
  if (!flags || !['severe', 'mild', 'caution', 'check'].some((level) => flags[level]?.length > 0)) return null;
  return (
    <div className="allergen-flag-list" aria-label={`Allergen flags for ${ingredient}`}>
      {flags.severe.map((member) => (
        <span className="allergen-flag flagged" key={`severe-${member}`}>
          {ingredient} — Severe allergy — {member}
        </span>
      ))}
      {flags.mild.map((member) => (
        <span className="allergen-flag flagged-mild" key={`mild-${member}`}>
          {ingredient} — Mild allergy — {member}
        </span>
      ))}
      {flags.caution.map((member) => (
        <span className="allergen-flag flagged-caution" key={`intolerance-${member}`}>
          {ingredient} — Intolerance — {member}
        </span>
      ))}
      {flags.check.map((member) => (
        <span className="allergen-flag check-source" key={`check-${member}`}>
          {ingredient} — May hide allergens — {member}
        </span>
      ))}
    </div>
  );
}
