import React, { useEffect, useMemo, useState } from 'react';

function memberProfile(email, name, allergens = []) {
  const byLevel = (level) => allergens
    .filter((item) => item.level === level)
    .map((item) => item.name);
  return {
    email,
    name,
    severe: byLevel('Severe allergy'),
    mild: byLevel('Mild allergy'),
    intolerances: byLevel('Intolerance'),
    restrictions: byLevel('Dietary preference'),
  };
}

function ProfileList({ title, items, emphasis = '' }) {
  return (
    <section className={`allergy-card-section ${emphasis}`}>
      <h3>{title}</h3>
      {items.length > 0 ? (
        <ul>{items.map((item) => <li key={item}>{item}</li>)}</ul>
      ) : (
        <p>None listed</p>
      )}
    </section>
  );
}

export function AllergyCard({ userName }) {
  const [householdName, setHouseholdName] = useState('');
  const [hasHousehold, setHasHousehold] = useState(false);
  const [members, setMembers] = useState([]);
  const [view, setView] = useState('household');
  const [loadState, setLoadState] = useState('loading');
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    let active = true;
    async function loadCardData() {
      try {
        const meRes = await fetch('/api/user/me');
        if (!meRes.ok) throw new Error('Could not identify the signed-in account.');
        const me = await meRes.json();
        const householdsRes = await fetch('/api/households');
        if (!householdsRes.ok) throw new Error('Could not load household details.');
        const households = await householdsRes.json();
        const household = households[0];
        let cardMembers;
        if (household) {
          const rosterRes = await fetch(`/api/households/${household.id}/allergens`);
          if (!rosterRes.ok) throw new Error('Could not load the household safety profiles.');
          const roster = await rosterRes.json();
          cardMembers = roster.map((member) => memberProfile(
            member.email,
            member.email === me.email && userName ? userName : member.email,
            Array.isArray(member.allergens) ? member.allergens : [],
          ));
        } else {
          const profileRes = await fetch('/api/my/allergens');
          if (!profileRes.ok) throw new Error('Could not load your safety profile.');
          cardMembers = [memberProfile(
            me.email,
            userName || me.email,
            await profileRes.json(),
          )];
        }
        if (!active) return;
        setHouseholdName(household?.name || '');
        setHasHousehold(Boolean(household));
        setMembers(cardMembers);
        setView(household ? 'household' : `member:${me.email}`);
        setLoadState('loaded');
      } catch (error) {
        if (!active) return;
        setLoadError(error.message || 'Could not load allergy card details.');
        setLoadState('error');
      }
    }
    loadCardData();
    return () => { active = false; };
  }, [userName]);

  const shownMembers = useMemo(() => {
    if (view === 'household') return members;
    const email = view.slice('member:'.length);
    return members.filter((member) => member.email === email);
  }, [members, view]);

  return (
    <main className="allergy-card-page flex-1 max-w-4xl mx-auto w-full p-4 md:p-8 flex flex-col gap-5">
      <div className="allergy-card-controls card flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="allergy-card-view" className="font-bold">Print view</label>
          <select
            id="allergy-card-view"
            className="form-input"
            value={view}
            onChange={(event) => setView(event.target.value)}
            disabled={loadState !== 'loaded'}
          >
            {hasHousehold && <option value="household">Whole household</option>}
            {members.map((member) => (
              <option key={member.email} value={`member:${member.email}`}>{member.name}</option>
            ))}
          </select>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => window.print()} disabled={loadState !== 'loaded'}>
          Print allergy card
        </button>
      </div>

      {loadState === 'loading' && <p role="status">Loading household profiles…</p>}
      {loadState === 'error' && <p className="flagged" role="alert">{loadError}</p>}
      {loadState === 'loaded' && shownMembers.length === 0 && <p>No profile data is available for this print view.</p>}

      {loadState === 'loaded' && shownMembers.length > 0 && (
        <article className={`allergy-card-print ${view === 'household' ? 'allergy-card-household' : 'allergy-card-individual'}`}>
          <header className="allergy-card-heading">
            <p className="allergy-card-eyebrow">Allergen Audit • Food safety</p>
            <h2>{view === 'household' ? householdName : shownMembers[0].name}</h2>
            <p>Check this card before preparing or serving food.</p>
          </header>
          <div className="allergy-card-members">
            {shownMembers.map((member) => (
              <section className="allergy-card-member" key={member.email}>
                {view === 'household' && <h3 className="allergy-card-member-name">{member.name}</h3>}
                <ProfileList title="Severe allergies" items={member.severe} emphasis="allergy-card-severe" />
                <ProfileList title="Mild allergies" items={member.mild} emphasis="allergy-card-mild" />
                <ProfileList title="Intolerances" items={member.intolerances} emphasis="allergy-card-intolerance" />
                <ProfileList title="Dietary restrictions" items={member.restrictions} emphasis="allergy-card-restrictions" />
              </section>
            ))}
          </div>
          <footer className="allergy-card-footer">
            Household information from member profiles • Keep current with the app
          </footer>
        </article>
      )}
    </main>
  );
}
