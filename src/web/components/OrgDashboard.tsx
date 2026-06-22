import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { User } from '../App';

interface OrgDashboardProps {
  token: string;
  user: User;
}

interface Org {
  id: string;
  name: string;
  slug: string;
}

interface Project {
  id: string;
  name: string;
  slug: string;
  org_id: string;
}

export function OrgDashboard({ token, user }: OrgDashboardProps) {
  const { org: orgSlug } = useParams<{ org: string }>();
  const [currentOrg, setCurrentOrg] = useState<Org | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [newProjectName, setNewProjectName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setSuccess(null);
    setLoading(true);

    fetch('/api/orgs', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json() as Promise<{ orgs: Org[] }>)
      .then(async ({ orgs: list }) => {
        if (cancelled) return;
        const found = list.find((o) => o.slug === orgSlug);
        if (!found) {
          setError('Organization not found');
          setLoading(false);
          return;
        }
        setCurrentOrg(found);

        const res = await fetch(`/api/orgs/${found.slug}/projects`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json()) as { projects: Project[] };
        if (cancelled) return;
        setProjects(data.projects);
        setLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err.message);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [token, orgSlug]);

  const createProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim() || !currentOrg) return;
    setError(null);
    setSuccess(null);

    let slug = newProjectName
      .toLowerCase()
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/[/?#&%<>{}|\\^~\[\]`@"'+=]+/g, '')
      .replace(/^-+|-+$/g, '');
    if (!slug) {
      slug = `project-${crypto.randomUUID().slice(0, 8)}`;
    }

    const res = await fetch(`/api/orgs/${currentOrg.slug}/projects`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: newProjectName.trim(), slug }),
    });
    const data = (await res.json()) as { project?: Project; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to create project');
      return;
    }
    if (data.project) {
      setProjects((prev) => [data.project!, ...prev]);
      setNewProjectName('');
      setSuccess('Project created');
    }
  };

  if (loading) {
    return <div className="dashboard"><p className="muted">Loading...</p></div>;
  }

  if (error && !currentOrg) {
    return (
      <div className="dashboard">
        <div className="alert error">{error}</div>
        <Link to="/" className="button">Back to Dashboard</Link>
      </div>
    );
  }

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div>
          <h2>{currentOrg?.name}</h2>
          <p className="muted">Organization workspace</p>
        </div>
        <div className="stats-row">
          <div className="stat-card"><strong>{projects.length}</strong><span>Boards</span></div>
        </div>
      </div>

      {error && <div className="alert error">{error}</div>}
      {success && <div className="alert success">{success}</div>}

      <section className="settings-section">
        <div className="section-header">
          <h3>Create Project</h3>
          <Link to={`/orgs/${currentOrg?.slug}/settings`} className="button">Organization Settings</Link>
        </div>
        <form onSubmit={createProject} className="inline-form">
          <input
            type="text"
            value={newProjectName}
            onChange={(e) => setNewProjectName(e.target.value)}
            placeholder="Project name"
          />
          <button type="submit" disabled={!newProjectName.trim()} className="primary">
            Create
          </button>
        </form>
      </section>

      <section className="projects-section">
        <div className="section-header">
          <h3>Boards</h3>
        </div>
        {projects.length === 0 ? (
          <div className="empty-state">
            <p>No boards yet.</p>
            <p className="muted">Create a project to start tracking work.</p>
          </div>
        ) : (
          <div className="project-grid">
            {projects.map((p) => (
              <Link key={p.id} to={`/projects/${p.id}`} className="project-card">
                <div className="project-card-header">
                  <h4>{p.name}</h4>
                </div>
                <p className="muted">Open board</p>
                <span className="button primary">Open Board →</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
