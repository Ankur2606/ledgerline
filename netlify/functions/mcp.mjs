// MCP over HTTP (streamable HTTP transport, JSON responses).
import { handleRpc, SERVER_INFO } from '../../mcp/server.mjs';
import { createStore } from '../../mcp/tools.mjs';

const store = createStore();

const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'content-type, mcp-protocol-version, accept',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
};

export default async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method === 'GET') {
    return new Response(JSON.stringify({ name: SERVER_INFO.name, version: SERVER_INFO.version, transport: 'streamable-http', note: 'POST JSON-RPC 2.0 here.' }), {
      headers: { 'content-type': 'application/json', ...cors },
    });
  }
  let msg;
  try { msg = await req.json(); } catch { return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }), { status: 400, headers: { 'content-type': 'application/json', ...cors } }); }
  const batch = Array.isArray(msg);
  const out = (batch ? msg : [msg]).map((m) => handleRpc(m, store)).filter(Boolean);
  const body = batch ? out : out[0] || { jsonrpc: '2.0', id: msg.id ?? null, result: {} };
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', ...cors } });
};

export const config = { path: '/mcp' };
