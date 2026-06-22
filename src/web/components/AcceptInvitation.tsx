import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { Landing } from './Landing';
import type { User } from '../App';

interface AcceptInvitationProps {
  token: string | null;
  user: User | null;
  onLogin: (idToken: string) => void;
  loginError: string | null;
}

interface InvitationInfo {
  id: string;
  email: string;
  org: { id: string; name: string; slug: string } | null;
  expires_at: string;
}

export function AcceptInvitation({ token, user, onLogin, loginError }: AcceptInvitationProps) {
  const { token: inviteToken } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const [invitation, setInvitation] = useState<InvitationInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accepted, setAccepted] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!inviteToken) {
      setError('Invalid invitation link');
      setLoading(false);
      return;
    }

    fetch(`/api/invitations/${inviteToken}`)
      .then((res) => {
        if (!res.ok) throw new Error('Invitation not found or expired');
        return res.json() as Promise<{ invitation: InvitationInfo }>;
      })
      .then((data) => {
        setInvitation(data.invitation);
        setLoading(false);
      })
      .catch((err) => {
        setError(err.message);
        setLoading(false);
      });
  }, [inviteToken]);

  const handleAccept = async () => {
    if (!token || !inviteToken) return;
    setError(null);
    try {
      const res = await fetch(`/api/invitations/${inviteToken}/accept`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await res.json()) as { org?: { slug: string }; error?: string };
      if (!res.ok) throw new Error(data.error || 'Failed to accept invitation');
      setAccepted(true);
      setTimeout(() => {
        navigate(data.org ? `/orgs/${data.org.slug}` : '/');
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to accept invitation');
    }
  };

  if (loading) {
    return (
      <div className="landing">
        <div className="setup-section">
          <p className="muted">Loading invitation...</p>
        </div>
      </div>
    );
  }

  if (error && !invitation) {
    return (
      <div className="landing">
        <div className="setup-section">
          <div className="alert error">{error}</div>
        </div>
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div className="landing">
        <div className="setup-section">
          <h2>You're invited to join {invitation?.org?.name}</h2>
          <p className="muted">
            Invitation sent to <strong>{invitation?.email}</strong>.
            <br />
            Sign in with Google to accept.
          </p>
          <Landing onLogin={onLogin} error={loginError} compact />
        </div>
      </div>
    );
  }

  if (accepted) {
    return (
      <div className="landing">
        <div className="setup-section">
          <div className="alert success">Invitation accepted! Redirecting...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="landing">
      <div className="setup-section">
        <h2>Join {invitation?.org?.name}</h2>
        <p className="muted">
          You're signed in as <strong>{user.email}</strong>.
        </p>
        {error && <div className="alert error">{error}</div>}
        <button onClick={handleAccept} className="primary" disabled={user.email.toLowerCase() !== invitation?.email.toLowerCase()}>
          Accept Invitation
        </button>
        {user.email.toLowerCase() !== invitation?.email.toLowerCase() && (
          <p className="muted">This invitation was sent to a different email address.</p>
        )}
      </div>
    </div>
  );
}
