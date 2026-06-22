import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import type { User } from '../App';

interface LayoutProps {
  user: User;
  onLogout: () => void;
}

interface Org {
  id: string;
  name: string;
  slug: string;
}

interface Project {
  id: string;
  org_id: string;
  name: string;
  slug: string;
}

export function Layout({ user, onLogout }: LayoutProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [currentOrg, setCurrentOrg] = useState<Org | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const location = useLocation();

  const token = localStorage.getItem('token');

  useEffect(() => {
    if (!token) return;
    setLoading(true);
    fetch('/api/orgs', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json() as Promise<{ orgs: Org[] }>)
      .then((data) => {
        setOrgs(data.orgs);
      })
      .catch(() => setOrgs([]))
      .finally(() => setLoading(false));
  }, [token]);

  useEffect(() => {
    if (!token || orgs.length === 0) {
      setCurrentOrg(null);
      setProjects([]);
      return;
    }

    let cancelled = false;

    async function resolveOrgAndProjects() {
      const orgMatch = location.pathname.match(/^\/orgs\/([^/]+)/);
      const projectMatch = location.pathname.match(/^\/projects\/([^/]+)/);

      let org: Org | undefined;
      if (orgMatch) {
        org = orgs.find((o) => o.slug === orgMatch![1]);
      } else if (projectMatch) {
        try {
          const res = await fetch(`/api/projects/${projectMatch[1]}`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const data = (await res.json()) as { project: Project };
            org = orgs.find((o) => o.id === data.project.org_id);
          }
        } catch {
          // ignore
        }
      }

      // Default to the first org so the menu is never empty.
      if (!org) {
        org = orgs[0];
      }

      if (cancelled) return;
      setCurrentOrg(org);

      if (org) {
        try {
          const res = await fetch(`/api/orgs/${org.slug}/projects`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = (await res.json()) as { projects: Project[] };
          if (!cancelled) setProjects(data.projects);
        } catch {
          if (!cancelled) setProjects([]);
        }
      } else {
        setProjects([]);
      }
    }

    resolveOrgAndProjects();

    return () => {
      cancelled = true;
    };
  }, [token, orgs, location.pathname]);

  const handleOrgChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const slug = e.target.value;
    if (slug) {
      navigate(`/orgs/${slug}`);
    }
  };

  return (
    <div className={`app-layout ${collapsed ? 'collapsed' : ''}`}>
      <aside className="sidebar">
        <div className="sidebar-header">
          <div className="brand" onClick={() => navigate('/')}>
            <span className="logo">TB</span>
            {!collapsed && <span>AgentBridge</span>}
          </div>
          <button
            className="collapse-btn"
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand menu' : 'Collapse menu'}
          >
            {collapsed ? '→' : '←'}
          </button>
        </div>

        <div className="org-selector">
          {loading ? (
            <span className="muted">Loading...</span>
          ) : (
            <>
              {!collapsed && <label htmlFor="org-select">Organization</label>}
              <select
                id="org-select"
                value={currentOrg?.slug ?? ''}
                onChange={handleOrgChange}
                disabled={orgs.length === 0}
              >
                {orgs.length === 0 && <option value="">No organizations</option>}
                {orgs.map((o) => (
                  <option key={o.id} value={o.slug}>
                    {o.name}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>

        <nav className="sidebar-nav">
          {currentOrg && (
            <NavLink
              to={`/orgs/${currentOrg.slug}`}
              end
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              <span className="icon">🏢</span>
              {!collapsed && <span>{currentOrg.name}</span>}
            </NavLink>
          )}

          {currentOrg && !collapsed && (
            <div className="sidebar-section">
              <span className="sidebar-section-title">Boards</span>
            </div>
          )}

          {projects.map((p) => (
            <NavLink
              key={p.id}
              to={`/projects/${p.id}`}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              <span className="icon">🗂️</span>
              {!collapsed && <span>{p.name}</span>}
            </NavLink>
          ))}

          {currentOrg && !collapsed && projects.length === 0 && (
            <span className="sidebar-empty">No boards yet</span>
          )}

          {currentOrg && (
            <NavLink
              to={`/orgs/${currentOrg.slug}/settings`}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              <span className="icon">⚙️</span>
              {!collapsed && <span>Org Settings</span>}
            </NavLink>
          )}
        </nav>

        <div className="sidebar-footer">
          <NavLink
            to="/settings"
            className={({ isActive }) => (isActive ? 'active' : '')}
          >
            <span className="icon">⚙️</span>
            {!collapsed && <span>Settings</span>}
          </NavLink>
          <div className="user-preview">
            {user.picture ? (
              <img src={user.picture} alt="" className="avatar" />
            ) : (
              <span className="avatar-placeholder">{user.name[0]}</span>
            )}
            {!collapsed && (
              <div className="user-info">
                <span className="user-name">{user.name}</span>
                <span className="user-email">{user.email}</span>
              </div>
            )}
          </div>
          {!collapsed && (
            <button onClick={onLogout} className="logout-btn">
              Logout
            </button>
          )}
        </div>
      </aside>

      <main className="main-content">
        <Outlet />
      </main>
    </div>
  );
}
