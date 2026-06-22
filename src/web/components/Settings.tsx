import { useEffect, useState } from 'react';
import type { User } from '../App';
import { SetupDocs } from './SetupDocs';

interface SettingsProps {
  token: string;
  user: User;
}

interface ApiToken {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  revoked_at: string | null;
}

export function Settings({ token, user }: SettingsProps) {
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [newTokenName, setNewTokenName] = useState('');
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTokens = () => {
    fetch('/api/tokens', { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json() as Promise<{ tokens: ApiToken[] }>)
      .then((data) => setTokens(data.tokens))
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    loadTokens();
  }, [token]);

  const createToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTokenName.trim()) return;
    const res = await fetch('/api/tokens', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ name: newTokenName }),
    });
    const data = (await res.json()) as { token: ApiToken & { token: string }; error?: string };
    if (!res.ok) {
      setError(data.error || 'Failed to create token');
      return;
    }
    setCreatedToken(data.token.token);
    setNewTokenName('');
    loadTokens();
  };

  const revokeToken = async (id: string) => {
    if (!confirm('Revoke this token? MCP clients using it will lose access.')) return;
    const res = await fetch(`/api/tokens/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      setError('Failed to revoke token');
      return;
    }
    loadTokens();
  };

  return (
    <div className="settings">
      <h2>Settings</h2>
      {error && <div className="alert error">{error}</div>}

      <section className="settings-section">
        <h3>Profile</h3>
        <p>
          <strong>{user.name}</strong>
        </p>
        <p className="muted">{user.email}</p>
      </section>

      <section className="settings-section">
        <h3>API & MCP Tokens</h3>
        <p className="muted">
          Generate revocable tokens for MCP clients, scripts, or third-party integrations. Tokens are
          shown only once after creation.
        </p>

        <form onSubmit={createToken} className="inline-form">
          <input
            type="text"
            value={newTokenName}
            onChange={(e) => setNewTokenName(e.target.value)}
            placeholder="Token name (e.g. Claude Desktop)"
          />
          <button type="submit" disabled={!newTokenName.trim()} className="primary">
            Generate Token
          </button>
        </form>

        {createdToken && (
          <div className="alert success">
            <p>New token created. Copy it now — it won’t be shown again:</p>
            <code className="token">{createdToken}</code>
            <button onClick={() => setCreatedToken(null)} className="dismiss">
              Dismiss
            </button>
          </div>
        )}

        <table className="token-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Prefix</th>
              <th>Created</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {tokens.map((t) => (
              <tr key={t.id} className={t.revoked_at ? 'revoked' : ''}>
                <td>{t.name}</td>
                <td>
                  <code>{t.prefix}••••</code>
                </td>
                <td>{new Date(t.created_at).toLocaleString()}</td>
                <td>{t.revoked_at ? `Revoked ${new Date(t.revoked_at).toLocaleString()}` : 'Active'}</td>
                <td>
                  {!t.revoked_at && (
                    <button onClick={() => revokeToken(t.id)} className="danger">
                      Revoke
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="settings-section">
        <SetupDocs origin={window.location.origin} />
      </section>
    </div>
  );
}
