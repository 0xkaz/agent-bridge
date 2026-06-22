import { useEffect, useState } from 'react';
import { HashRouter, Routes, Route, Navigate, Outlet } from 'react-router-dom';
import { Landing } from './components/Landing';
import { Layout } from './components/Layout';
import { GlobalDashboard } from './components/GlobalDashboard';
import { OrgDashboard } from './components/OrgDashboard';
import { OrgSettings } from './components/OrgSettings';
import { Board } from './components/Board';
import { Settings } from './components/Settings';
import { AcceptInvitation } from './components/AcceptInvitation';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: unknown) => void;
          renderButton: (element: HTMLElement, config: unknown) => void;
        };
      };
    };
  }
}

export interface User {
  id: string;
  email: string;
  name: string;
  picture: string | null;
  org_id: string;
}

export interface Project {
  id: string;
  org_id: string;
  name: string;
  slug: string;
  created_at: string;
}

function AppContent() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('token'));
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => {
        if (!res.ok) throw new Error('Session expired');
        return res.json() as Promise<{ user: User }>;
      })
      .then((data) => setUser(data.user))
      .catch(() => {
        localStorage.removeItem('token');
        setToken(null);
      });
  }, [token]);

  const handleLogin = async (idToken: string) => {
    setError(null);
    try {
      const res = await fetch('/api/auth/google', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id_token: idToken }),
      });
      const data = (await res.json()) as { token: string; user: User; error?: string };
      if (!res.ok) throw new Error(data.error || 'Login failed');
      localStorage.setItem('token', data.token);
      setToken(data.token);
      setUser(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    }
  };

  const handleLogout = () => {
    localStorage.removeItem('token');
    setToken(null);
    setUser(null);
  };

  return (
    <HashRouter>
      <Routes>
        <Route
          path="/invitations/:token"
          element={
            <AcceptInvitation
              token={token}
              user={user}
              onLogin={handleLogin}
              loginError={error}
            />
          }
        />
        <Route element={user && token ? <Outlet /> : <Landing onLogin={handleLogin} error={error} />}>
          <Route element={<Layout user={user!} onLogout={handleLogout} />}>
            <Route path="/" element={<GlobalDashboard token={token!} user={user!} />} />
            <Route path="/orgs/:org" element={<OrgDashboard token={token!} user={user!} />} />
            <Route path="/orgs/:org/settings" element={<OrgSettings token={token!} user={user!} />} />
            <Route path="/projects/:project" element={<Board token={token!} />} />
            <Route path="/settings" element={<Settings token={token!} user={user!} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Route>
      </Routes>
    </HashRouter>
  );
}

export function App() {
  return <AppContent />;
}
