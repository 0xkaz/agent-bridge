import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { User } from '../App';

interface OrgSettingsProps {
  token: string;
  user: User;
}

interface Org {
  id: string;
  name: string;
  slug: string;
}

interface Invitation {
  id: string;
  email: string;
  token: string;
  created_at: string;
  expires_at: string;
}

export function OrgSettings({ token }: OrgSettingsProps) {
  const { org: orgSlug } = useParams<{ org: string }>();
  const [currentOrg, setCurrentOrg] = useState<Org | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setSuccess(null);
    setInviteLink(null);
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

        const res = await fetch(`/api/orgs/${found.slug}/invitations`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json()) as { invitations?: Invitation[] };
        if (cancelled) return;
        setInvitations(data.invitations ?? []);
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

  const inviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim() || !currentOrg) return;
    setError(null);
    setSuccess(null);
    setInviteLink(null);

    const res = await fetch(`/api/orgs/${currentOrg.slug}/invitations`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: inviteEmail.trim() }),
    });
    const data = (await res.json()) as { invitation?: Invitation; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to create invitation');
      return;
    }
    if (data.invitation) {
      setInvitations((prev) => [data.invitation!, ...prev]);
      const link = `${window.location.origin}/#/invitations/${data.invitation.token}`;
      setInviteLink(link);
      setInviteEmail('');
      setSuccess('Invitation created');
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
          <h2>{currentOrg?.name} — Settings</h2>
          <p className="muted">Organization settings</p>
        </div>
      </div>

      {error && <div className="alert error">{error}</div>}
      {success && <div className="alert success">{success}</div>}

      <section className="settings-section">
        <h3>Invite Member</h3>
        <form onSubmit={inviteMember} className="inline-form">
          <input
            type="email"
            value={inviteEmail}
            onChange={(e) => setInviteEmail(e.target.value)}
            placeholder="member@example.com"
          />
          <button type="submit" disabled={!inviteEmail.trim()} className="primary">
            Invite
          </button>
        </form>
        {inviteLink && (
          <div className="invite-link">
            <p className="muted">Share this link:</p>
            <input type="text" readOnly value={inviteLink} onFocus={(e) => e.target.select()} />
          </div>
        )}
        {invitations.length > 0 && (
          <div className="invitations-list">
            <h4>Pending invitations</h4>
            <ul>
              {invitations.map((inv) => (
                <li key={inv.id}>
                  <span>{inv.email}</span>
                  <span className="muted">{new Date(inv.expires_at).toLocaleDateString()}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
