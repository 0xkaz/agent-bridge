import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { User } from '../App';

interface GlobalDashboardProps {
  token: string;
  user: User;
}

interface Org {
  id: string;
  name: string;
  slug: string;
}

export function GlobalDashboard({ token, user }: GlobalDashboardProps) {
  const [orgs, setOrgs] = useState<Org[]>([]);
  const [newOrgName, setNewOrgName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/orgs', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json() as Promise<{ orgs: Org[] }>)
      .then((data) => {
        setOrgs(data.orgs);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [token]);

  const createOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrgName.trim()) return;
    setError(null);

    let slug = newOrgName
      .toLowerCase()
      .trim()
      .replace(/[\s_]+/g, '-')
      .replace(/[/?#&%<>{}|\\^~\[\]`@"'+=]+/g, '')
      .replace(/^-+|-+$/g, '');
    if (!slug) {
      slug = `org-${crypto.randomUUID().slice(0, 8)}`;
    }

    const res = await fetch('/api/orgs', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: newOrgName.trim(), slug }),
    });
    const data = (await res.json()) as { org?: Org; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to create organization');
      return;
    }
    if (data.org) {
      setOrgs((prev) => [data.org!, ...prev]);
      setNewOrgName('');
    }
  };

  if (loading) {
    return <div className="dashboard"><p className="muted">Loading...</p></div>;
  }

  return (
    <div className="dashboard">
      <div className="dashboard-header">
        <div>
          <h2>Dashboard</h2>
          <p className="muted">
            Welcome back, <strong>{user.name}</strong>
          </p>
        </div>
      </div>

      {error && <div className="alert error">{error}</div>}

      <section className="settings-section">
        <h3>Create Organization</h3>
        <form onSubmit={createOrg} className="inline-form">
          <input
            type="text"
            value={newOrgName}
            onChange={(e) => setNewOrgName(e.target.value)}
            placeholder="Organization name"
          />
          <button type="submit" disabled={!newOrgName.trim()} className="primary">
            Create
          </button>
        </form>
      </section>

      <section className="projects-section">
        <div className="section-header">
          <h3>Your Organizations</h3>
        </div>
        {orgs.length === 0 ? (
          <div className="empty-state">
            <p>No organizations yet.</p>
            <p className="muted">Create one to start managing boards.</p>
          </div>
        ) : (
          <div className="project-grid">
            {orgs.map((o) => (
              <Link key={o.id} to={`/orgs/${o.slug}`} className="project-card">
                <div className="project-card-header">
                  <h4>{o.name}</h4>
                  <code>{o.slug}</code>
                </div>
                <p className="muted">View projects and boards.</p>
                <span className="button primary">Open →</span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
