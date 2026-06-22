import { Hono } from 'hono';
import { createApiRoutes } from './api/routes';
import { handleMcpMessage, handleMcpSse } from './mcp/server';
import type { Env } from './types';

const app = new Hono<{ Bindings: Env }>();

app.route('/api', createApiRoutes());

app.get('/mcp', (c) => handleMcpSse(c));
app.post('/mcp', (c) => handleMcpMessage(c));

// Health check
app.get('/health', (c) => c.json({ ok: true }));

export default app;
