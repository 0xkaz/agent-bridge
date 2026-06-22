export function SetupDocs({ origin }: { origin: string }) {
  return (
    <div className="setup-docs">
      <div className="setup-card">
        <div className="setup-card-header">
          <span className="setup-icon">🔌</span>
          <h3>MCP Configuration</h3>
        </div>
        <p className="muted">
          Add AgentBridge to any MCP-compatible client (Claude Desktop, Cursor, Codex, etc.). Generate
          a token in Settings first, then use the SSE endpoint below with{' '}
          <code>Authorization: Bearer &lt;token&gt;</code>.
        </p>
        <pre className="code-block">
          {JSON.stringify(
            {
              mcpServers: {
                agentbridge: {
                  url: `${origin}/mcp`,
                },
              },
            },
            null,
            2
          )}
        </pre>
        <p className="muted tip">
          <strong>Tip:</strong> Some MCP clients do not yet support custom headers. In those cases, run
          a small local proxy that adds the <code>Authorization</code> header, or use the REST API
          directly.
        </p>
      </div>

      <div className="setup-card">
        <div className="setup-card-header">
          <span className="setup-icon">🌐</span>
          <h3>REST API</h3>
        </div>
        <p className="muted">
          All endpoints require <code>Authorization: Bearer &lt;token&gt;</code>. Generate tokens on
          the Settings page.
        </p>
        <ul className="api-list">
          <li>
            <code>GET /api/orgs</code> — list organizations
          </li>
          <li>
            <code>POST /api/orgs</code> — create organization
          </li>
          <li>
            <code>PATCH /api/users/me/org</code> — switch active organization
          </li>
          <li>
            <code>GET /api/orgs/:org/projects</code> — list projects
          </li>
          <li>
            <code>POST /api/orgs/:org/projects</code> — create project
          </li>
          <li>
            <code>GET /api/projects/:project/columns</code> — list lists/columns
          </li>
          <li>
            <code>POST /api/projects/:project/columns</code> — create list/column
          </li>
          <li>
            <code>PATCH /api/projects/:project/columns/:column</code> — rename list/column
          </li>
          <li>
            <code>PATCH /api/projects/:project/columns/:column/position</code> — reorder list/column
          </li>
          <li>
            <code>DELETE /api/projects/:project/columns/:column</code> — archive empty list/column
          </li>
          <li>
            <code>GET /api/projects/:project/tasks</code> — list tasks
          </li>
          <li>
            <code>POST /api/projects/:project/tasks</code> — create task
          </li>
          <li>
            <code>PATCH /api/tasks/:task</code> — move task to another list/column
          </li>
          <li>
            <code>GET /api/projects/:project/history</code> — project activity
          </li>
          <li>
            <code>GET /api/tasks/:task/comments</code> — list comments
          </li>
          <li>
            <code>POST /api/tasks/:task/comments</code> — add comment
          </li>
          <li>
            <code>GET /api/tokens</code> — list tokens
          </li>
          <li>
            <code>POST /api/tokens</code> — generate token
          </li>
          <li>
            <code>DELETE /api/tokens/:id</code> — revoke token
          </li>
          <li>
            <code>GET /api/events?token=&lt;token&gt;</code> — SSE event stream
          </li>
          <li>
            <code>POST /api/orgs/:org/invitations</code> — invite a user (public accept)
          </li>
          <li>
            <code>GET /api/orgs/:org/invitations</code> — list pending invitations
          </li>
          <li>
            <code>GET /api/invitations/:token</code> — get invitation info (public)
          </li>
          <li>
            <code>POST /api/invitations/:token/accept</code> — accept an invitation (public)
          </li>
        </ul>
      </div>
    </div>
  );
}
