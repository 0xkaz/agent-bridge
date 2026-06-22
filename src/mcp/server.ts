import type { Context } from 'hono';
import { z } from 'zod';
import { Database } from '../db';
import { AuthError, requireAuth } from '../auth';
import { broadcaster } from '../api/routes';
import {
  ListOrgsInput,
  ListProjectsInput,
  ListColumnsInput,
  CreateTaskInput,
  UpdateStatusInput,
  CommentInput,
  listOrgs,
  listProjects,
  listColumns,
  createTask,
  updateStatus,
  addComment,
} from './tools';
import type { Env, User } from '../types';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number;
  method: string;
  params?: Record<string, unknown>;
}

interface JsonRpcResponse {
  jsonrpc: '2.0';
  id?: string | number;
  result?: unknown;
  error?: { code: number; message: string };
}

const transports = new Map<string, McpSseTransport>();

const encoder = new TextEncoder();

class McpSseTransport {
  sessionId = crypto.randomUUID();
  private controller?: ReadableStreamDefaultController<Uint8Array>;

  constructor(
    private user: User,
    private env: Env
  ) {}

  setController(controller: ReadableStreamDefaultController<Uint8Array>): void {
    this.controller = controller;
  }

  send(message: JsonRpcResponse | JsonRpcRequest): void {
    if (!this.controller) return;
    try {
      this.controller.enqueue(encoder.encode(`data: ${JSON.stringify(message)}\n\n`));
    } catch {
      // Client disconnected.
    }
  }

  async handleMessage(message: JsonRpcRequest): Promise<void> {
    const db = new Database(this.env.DB);
    const response = await handleMcpRequest(db, this.user, message);
    if (response) this.send(response);
  }
}

async function handleMcpRequest(
  db: Database,
  user: User,
  req: JsonRpcRequest
): Promise<JsonRpcResponse | null> {
  const { id, method, params } = req;

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'agent-bridge', version: '0.1.0' },
      },
    };
  }

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: [
          {
            name: 'list_orgs',
            description: 'List organizations the user belongs to',
            inputSchema: zodToJsonSchema(ListOrgsInput),
          },
          {
            name: 'list_projects',
            description: 'List projects within an organization',
            inputSchema: zodToJsonSchema(ListProjectsInput),
          },
          {
            name: 'list_columns',
            description: 'List columns (lists) within a project',
            inputSchema: zodToJsonSchema(ListColumnsInput),
          },
          {
            name: 'create_task',
            description: 'Create a new task in a project',
            inputSchema: zodToJsonSchema(CreateTaskInput),
          },
          {
            name: 'update_status',
            description: 'Update the status of a task',
            inputSchema: zodToJsonSchema(UpdateStatusInput),
          },
          {
            name: 'comment',
            description: 'Add a comment to a task',
            inputSchema: zodToJsonSchema(CommentInput),
          },
        ],
      },
    };
  }

  if (method === 'tools/call') {
    const args = (params?.arguments ?? {}) as Record<string, unknown>;
    try {
      switch (params?.name) {
        case 'list_orgs':
          return { jsonrpc: '2.0', id, result: await listOrgs(db, user) };
        case 'list_projects':
          return { jsonrpc: '2.0', id, result: await listProjects(db, user, ListProjectsInput.parse(args)) };
        case 'list_columns':
          return { jsonrpc: '2.0', id, result: await listColumns(db, user, ListColumnsInput.parse(args)) };
        case 'create_task':
          return {
            jsonrpc: '2.0',
            id,
            result: await createTask(db, user, CreateTaskInput.parse(args), broadcaster.broadcast.bind(broadcaster)),
          };
        case 'update_status':
          return {
            jsonrpc: '2.0',
            id,
            result: await updateStatus(db, user, UpdateStatusInput.parse(args), broadcaster.broadcast.bind(broadcaster)),
          };
        case 'comment':
          return {
            jsonrpc: '2.0',
            id,
            result: await addComment(db, user, CommentInput.parse(args), broadcaster.broadcast.bind(broadcaster)),
          };
        default:
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Unknown tool: ${String(params?.name)}` },
          };
      }
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: err instanceof Error ? err.message : 'Invalid params' },
      };
    }
  }

  return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unknown method: ${method}` } };
}

export async function handleMcpSse(c: Context<{ Bindings: Env }>): Promise<Response> {
  const db = new Database(c.env.DB);
  let user: User;
  try {
    user = await requireAuth(db, c.req.header('Authorization') ?? null);
  } catch (err) {
    if (err instanceof AuthError) {
      return c.json({ error: err.message }, err.status as never);
    }
    return c.json({ error: 'Unauthorized' }, 401 as never);
  }

  const transport = new McpSseTransport(user, c.env);
  transports.set(transport.sessionId, transport);

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      transport.setController(controller);
      controller.enqueue(
        encoder.encode(`event: endpoint\ndata: /mcp?sessionId=${transport.sessionId}\n\n`)
      );
    },
    cancel() {
      transports.delete(transport.sessionId);
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-MCP-Session-Id': transport.sessionId,
    },
  });
}

export async function handleMcpMessage(c: Context<{ Bindings: Env }>): Promise<Response> {
  const sessionId = c.req.query('sessionId');
  if (!sessionId) {
    return c.json({ error: 'Missing sessionId' }, 400 as never);
  }
  const transport = transports.get(sessionId);
  if (!transport) {
    return c.json({ error: 'Session not found' }, 404 as never);
  }

  const body = (await c.req.json()) as JsonRpcRequest;
  await transport.handleMessage(body);
  return c.body(null, 202);
}

function zodToJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const shape = (schema as z.ZodObject<Record<string, z.ZodType>>).shape;
  const properties: Record<string, unknown> = {};
  const required: string[] = [];
  for (const [key, value] of Object.entries(shape)) {
    properties[key] = zodTypeToJsonSchema(value as z.ZodType);
    if (!(value instanceof z.ZodOptional)) {
      required.push(key);
    }
  }
  return {
    type: 'object',
    properties,
    required,
  };
}

function zodTypeToJsonSchema(type: z.ZodType): Record<string, unknown> {
  if (type instanceof z.ZodString) return { type: 'string' };
  if (type instanceof z.ZodOptional) return zodTypeToJsonSchema(type.unwrap());
  if (type instanceof z.ZodEnum) return { type: 'string', enum: type.options };
  return { type: 'string' };
}
