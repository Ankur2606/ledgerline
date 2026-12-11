// Minimal MCP server: JSON-RPC 2.0 over stdio, no dependencies.
// Run: node mcp/server.mjs   (stdio transport)
import { TOOL_DEFS, createStore, callTool, describeVerdict } from './tools.mjs';

export const SERVER_INFO = { name: 'ledgerline', version: '1.0.0' };

export function handleRpc(message, store) {
  const { id, method, params } = message || {};
  const reply = (result) => ({ jsonrpc: '2.0', id, result });
  const fail = (code, msg) => ({ jsonrpc: '2.0', id, error: { code, message: msg } });

  if (method === 'initialize') {
    return reply({
      protocolVersion: params?.protocolVersion || '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: 'Payment-claim verification over a real statement export. Call ingest_statement first, then verify_claim with the customer message verbatim. Quote the evidence rows back to the person; never claim money moved without one.',
    });
  }
  if (method === 'notifications/initialized' || method === 'initialized') return null;
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: TOOL_DEFS });
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments || {};
    const result = callTool(name, args, store);
    const text = name === 'verify_claim' && result.status ? describeVerdict(result) : JSON.stringify(result, null, 2);
    return reply({
      content: [{ type: 'text', text }],
      structuredContent: result,
      isError: Boolean(result.error),
    });
  }
  if (method === 'resources/list') return reply({ resources: [] });
  if (method === 'prompts/list') return reply({ prompts: [] });
  return fail(-32601, `method not found: ${method}`);
}

export async function runStdio() {
  const store = createStore();
  let buffer = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    buffer += chunk;
    let idx;
    while ((idx = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } }) + '\n'); continue; }
      const out = handleRpc(msg, store);
      if (out) process.stdout.write(JSON.stringify(out) + '\n');
    }
  });
  process.stderr.write('ledgerline mcp server ready on stdio\n');
}

if (import.meta.url === `file://${process.argv[1]}`) runStdio();
