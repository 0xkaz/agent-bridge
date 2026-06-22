import { useEffect, useRef, useState } from 'react';
import { SetupDocs } from './SetupDocs';

interface LandingProps {
  onLogin: (idToken: string) => void;
  error: string | null;
  compact?: boolean;
}

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID;

export function Landing({ onLogin, error, compact }: LandingProps) {
  const buttonRef = useRef<HTMLDivElement>(null);
  const [scriptError, setScriptError] = useState<string | null>(null);

  useEffect(() => {
    if (!CLIENT_ID) {
      setScriptError('Google Client ID is not configured. Check .env and rebuild.');
      return;
    }

    let cancelled = false;
    const render = () => {
      if (cancelled || !buttonRef.current || !window.google?.accounts) return;
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: (response: { credential: string }) => {
          onLogin(response.credential);
        },
      });
      window.google.accounts.id.renderButton(buttonRef.current, {
        theme: 'filled_blue',
        size: 'large',
        type: 'standard',
        text: 'signin_with',
        shape: 'rectangular',
      });
    };

    if (window.google?.accounts) {
      render();
      return;
    }

    const interval = setInterval(() => {
      if (window.google?.accounts) {
        clearInterval(interval);
        render();
      }
    }, 100);

    const timeout = setTimeout(() => {
      clearInterval(interval);
      if (!window.google?.accounts) {
        setScriptError('Google Identity Services script failed to load. Check network/ad-blocker.');
      }
    }, 10000);

    return () => {
      cancelled = true;
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [onLogin]);

  if (compact) {
    return (
      <div className="hero-cta">
        <div ref={buttonRef} className="google-button" />
        {!CLIENT_ID && (
          <p className="error">
            Missing VITE_GOOGLE_CLIENT_ID. Set it in <code>.env</code> and run{' '}
            <code>npm run build</code>.
          </p>
        )}
        {scriptError && <p className="error">{scriptError}</p>}
        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="landing">
      <nav className="landing-nav">
        <div className="brand">
          <span className="logo">AB</span>
          <span>AgentBridge</span>
        </div>
        <a
          href="https://github.com/0xkaz/agent-bridge"
          target="_blank"
          rel="noopener noreferrer"
          className="github-link"
        >
          GitHub
        </a>
      </nav>
      <header className="hero">
        <div className="hero-content">
          <h1>AgentBridge</h1>
          <p className="hero-subtitle">
            A fast, simple Kanban board where humans and AI agents collaborate on tasks.
          </p>
          <p className="hero-description">
            Powered by the Model Context Protocol (MCP), AgentBridge lets Claude, Cursor, Codex,
            and your team work from the same source of truth. Create tasks, update status, and
            track progress in real time — via the web UI, REST API, or MCP.
          </p>
          <div className="hero-cta">
            <div ref={buttonRef} className="google-button" />
            {!CLIENT_ID && (
              <p className="error">
                Missing VITE_GOOGLE_CLIENT_ID. Set it in <code>.env</code> and run{' '}
                <code>npm run build</code>.
              </p>
            )}
            {scriptError && <p className="error">{scriptError}</p>}
            {error && <p className="error">{error}</p>}
          </div>
        </div>
        <div className="hero-preview">
          <div className="board-preview">
            <div className="preview-column">
              <h4>To Do</h4>
              <div className="preview-card">🤖 Plan AI integration</div>
              <div className="preview-card">👤 Review requirements</div>
            </div>
            <div className="preview-column">
              <h4>In Progress</h4>
              <div className="preview-card active">⚡ Build MCP server</div>
            </div>
            <div className="preview-column">
              <h4>Done</h4>
              <div className="preview-card done">✅ Set up D1 schema</div>
            </div>
          </div>
        </div>
      </header>
      <section className="features">
        <div className="feature">
          <h3>🤖 MCP Native</h3>
          <p>Connect any MCP-compatible agent and let it create, update, and comment on tasks.</p>
        </div>
        <div className="feature">
          <h3>🌐 REST API</h3>
          <p>Full HTTP API with revocable tokens for integrations, webhooks, and custom clients.</p>
        </div>
        <div className="feature">
          <h3>⚡ Real-Time Sync</h3>
          <p>SSE keeps the board in sync across browsers and agents as tasks changes.</p>
        </div>
        <div className="feature">
          <h3>🔐 Google OAuth</h3>
          <p>Sign in securely, manage multiple API tokens, and revoke access anytime.</p>
        </div>
      </section>
      <section className="setup-section">
        <h2>Get Connected</h2>
        <SetupDocs origin={typeof window !== 'undefined' ? window.location.origin : 'https://example.com'} />
      </section>
      <footer className="landing-footer">
        <p>
          AgentBridge — ship with less chaos.{' '}
          <a href="https://github.com/0xkaz/agent-bridge" target="_blank" rel="noopener noreferrer">
            Open source on GitHub
          </a>
        </p>
      </footer>
    </div>
  );
}
