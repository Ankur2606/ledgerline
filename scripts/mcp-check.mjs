// Checks the MCP server the way a real client does: official SDK, stdio
// transport, handshake, tools/list, then two tool calls.
//   npm i @modelcontextprotocol/sdk && node scripts/mcp-check.mjs
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { readFileSync } from 'node:fs';

const transport = new StdioClientTransport({ command: 'node', args: ['mcp/server.mjs'] });
const client = new Client({ name: 'ledgerline-check', version: '1.0.0' }, { capabilities: {} });
await client.connect(transport);
console.log('connected:', JSON.stringify(client.getServerVersion()));

const { tools } = await client.listTools();
console.log('tools:', tools.map((t) => t.name).join(', '));

const csv = readFileSync('data/statements/hdfc-current-nov2026.csv', 'utf8');
const ing = await client.callTool({ name: 'ingest_statement', arguments: { statement_csv: csv, label: 'nov' } });
console.log('ingest:', ing.structuredContent.rows, 'rows, covers', ing.structuredContent.covers.from, '->', ing.structuredContent.covers.to);

for (const claim of [
  'I paid ₹1,499 on 14 Nov 2026 but the order failed. Please refund. UTR 402318765401',
  '₹1,299 paid on 20 Nov 2026, order failed, refund please. UTR 403199887766',
]) {
  const v = await client.callTool({ name: 'verify_claim', arguments: { ledger_id: ing.structuredContent.ledger_id, claim, as_of: '2026-12-01' } });
  console.log(`\nclaim: ${claim}\n${v.content[0].text}`);
}
await client.close();
