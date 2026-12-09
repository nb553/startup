import React, { useState, useEffect } from 'react';
import './app.css';
import { BrowserRouter, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Login } from './login/login';
import { Dashboard } from './dashboard/dashboard';
import { Lookup } from './lookup/lookup';
import { Profile } from './profile/profile';
import { Register } from './register/register';
import { AllergyCard } from './allergy-card/allergy-card';

export default function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}

function AppContent() {
  const [userName, setUserName] = useState(() => localStorage.getItem('userName') || '');
  const [householdMembers, setHouseholdMembers] = useState([]);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    fetch('/api/user/me')
      .then((res) => {
        if (!res.ok) {
          localStorage.removeItem('userName');
          setUserName('');
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadHouseholdMembers() {
      if (!userName) {
        setHouseholdMembers([]);
        return;
      }

      try {
        const householdsRes = await fetch('/api/households');
        if (!householdsRes.ok) {
          throw new Error(`Could not load households (${householdsRes.status})`);
        }
        const households = await householdsRes.json();
        const savedId = localStorage.getItem('selectedHouseholdId');
        const household = households.find((item) => item.id === savedId) || households[0];
        if (!household) {
          if (!cancelled) setHouseholdMembers([]);
          return;
        }

        const membersRes = await fetch(`/api/households/${household.id}/allergens`);
        if (!membersRes.ok) {
          throw new Error(`Could not load household members (${membersRes.status})`);
        }
        const members = await membersRes.json();
        if (!cancelled) setHouseholdMembers(members);
      } catch (error) {
        console.error('Household roster could not be loaded:', error);
        if (!cancelled) setHouseholdMembers([]);
      }
    }

    loadHouseholdMembers();
    return () => { cancelled = true; };
  }, [userName, location.pathname]);

  function logout() {
    fetch('/api/auth/logout', { method: 'DELETE' }).catch(() => {});
    localStorage.removeItem('userName');
    localStorage.removeItem('userEmail');
    localStorage.removeItem('selectedHouseholdId');
    setUserName('');
    navigate('/');
  }

  return (
      <div className="body">
        <header className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 p-4 md:px-8 bg-[var(--navy)] border-b-4 border-[var(--teal)]">
          <div>
            <h1 className="text-2xl md:text-3xl text-white italic">Allergen Audit</h1>
            {userName && (
              <p className="text-sm text-white/80">
                Logged in as <b>{userName}</b>{' '}
                <button onClick={logout} className="logout-link underline text-white/80 ml-2 bg-transparent border-0 p-0 cursor-pointer">
                  (log out)
                </button>
              </p>
            )}
            {householdMembers.length > 0 && (
              <ul className="household-roster" aria-label="Household members">
                {householdMembers.map((member, index) => {
                  const email = member.email || '';
                  const accountEmail = localStorage.getItem('userEmail');
                  const label = email === accountEmail && userName ? userName : member.name || email;
                  const initials = (label || email)
                    .split(/[\s@._-]+/)
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((part) => part[0].toUpperCase())
                    .join('');
                  const avatarColors = ['var(--teal)', 'var(--yellow)', 'var(--coral)', 'var(--green)', 'var(--cream)'];
                  return (
                    <li className="roster-chip" key={email}>
                      <span className="roster-avatar" style={{ backgroundColor: avatarColors[index % avatarColors.length] }} aria-hidden="true">
                        {initials}
                      </span>
                      {label}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <nav>
            <ul className="flex flex-wrap gap-4 list-none p-0 m-0">
              <li><NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'current-page' : '')}>Dashboard</NavLink></li>
              <li><NavLink to="/profile" className={({ isActive }) => (isActive ? 'current-page' : '')}>Profile</NavLink></li>
              <li><NavLink to="/lookup" className={({ isActive }) => (isActive ? 'current-page' : '')}>Lookup</NavLink></li>
              <li><NavLink to="/allergy-card" className={({ isActive }) => (isActive ? 'current-page' : '')}>Allergy Card</NavLink></li>
            </ul>
          </nav>
        </header>

        <Routes>
          <Route path='/' element={userName ? <Navigate to="/dashboard" replace /> : <Login setUserName={setUserName} />} exact />
          <Route
            path='/dashboard'
            element={
              <RequireAuth userName={userName}>
                <Dashboard userName={userName} />
              </RequireAuth>
            }
          />
          <Route
            path='/profile'
            element={
              <RequireAuth userName={userName}>
                <Profile userName={userName} />
              </RequireAuth>
            }
          />
          <Route
            path='/lookup'
            element={
              <RequireAuth userName={userName}>
                <Lookup userName={userName} />
              </RequireAuth>
            }
          />
          <Route
            path='/allergy-card'
            element={
              <RequireAuth userName={userName}>
                <AllergyCard userName={userName} />
              </RequireAuth>
            }
          />
          <Route path='/register' element={<Register setUserName={setUserName} />} />
          <Route path='*' element={<NotFound />} />
        </Routes>

        <footer className="app-footer p-4 bg-[var(--navy)] border-t-4 border-[var(--teal)] text-center text-white">
          <span>Natasha Burkart</span>
          <br />
          <a href="https://github.com/nb553/startup" className="text-[var(--teal)] underline">GitHub</a>
        </footer>
      </div>
  );
}

function NotFound() {
  return <main>404: Return to sender. Address unknown.</main>;
}

function RequireAuth({ userName, children }) {
  if (!userName) {
    return <Navigate to='/' replace />;
  }
  return children;
}
