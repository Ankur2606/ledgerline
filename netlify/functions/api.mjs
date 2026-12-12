// HTTP API. Stateless by design: the caller sends the statement text with the
// claim, so nothing is stored between requests.
import { ingest, verify } from '../../core/ledger.mjs';
import { runAgent } from '../../core/agent.mjs';
import { appendEntry, verifyChain, findRepeat } from '../../core/claimlog.mjs';
import { buildPack } from '../../core/pack.mjs';

const json = (body, status = 200) => new Response(JSON.stringify(body, null, 2), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS' },
});

export default async (req, context) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/\/+$/, '');
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS' } });

  if (path.endsWith('/health')) return json({ ok: true, engine: 'ledgerline/1.0.0', model_key: Boolean(process.env.GEMINI_API_KEY) });

  if (req.method !== 'POST') return json({ error: 'POST a JSON body' }, 405);

  let body;
  try { body = await req.json(); } catch { return json({ error: 'invalid JSON body' }, 400); }

  if (path.endsWith('/ingest')) {
    if (!body.statement_csv) return json({ error: 'statement_csv is required' }, 400);
    const ledger = ingest(String(body.statement_csv), { source: body.label || 'api' });
    if (!ledger.ok) return json({ error: 'could not read that statement', detail: ledger.error, warnings: ledger.warnings }, 422);
    return json({ ok: true, format: ledger.format, coverage: ledger.coverage, stats: ledger.stats, warnings: ledger.warnings });
  }

  if (path.endsWith('/verify')) {
    if (!body.statement_csv) return json({ error: 'statement_csv is required' }, 400);
    if (!body.claim) return json({ error: 'claim is required' }, 400);
    const ledger = ingest(String(body.statement_csv), { source: 'api' });
    if (!ledger.ok) return json({ error: 'could not read that statement', detail: ledger.error }, 422);
    const verdict = verify(ledger, String(body.claim), { asOf: body.as_of || new Date().toISOString().slice(0, 10) });
    return json(verdict);
  }

  if (path.endsWith('/agent')) {
    if (!body.statement_csv || !body.message) return json({ error: 'statement_csv and message are required' }, 400);
    const result = await runAgent({
      statementText: String(body.statement_csv),
      message: String(body.message),
      asOf: body.as_of || new Date().toISOString().slice(0, 10),
      apiKey: process.env.GEMINI_API_KEY,
      model: process.env.GEMINI_MODEL,
    });
    return json(result);
  }

  if (path.endsWith('/adjudicate')) {
    if (!body.statement_csv) return json({ error: 'statement_csv is required' }, 400);
    if (!body.claim) return json({ error: 'claim is required' }, 400);
    const ledger = ingest(String(body.statement_csv), { source: 'api' });
    if (!ledger.ok) return json({ error: 'could not read that statement', detail: ledger.error }, 422);
    const verdict = verify(ledger, String(body.claim), { asOf: body.as_of || new Date().toISOString().slice(0, 10) });
    const log = Array.isArray(body.log) ? body.log : [];
    const before = await verifyChain(log);
    if (!before.ok) return json({ error: 'the supplied log does not verify', chain: before }, 409);
    const repeat = findRepeat(log, verdict.claim);
    const entry = await appendEntry(log, verdict, { repeatOf: repeat ? repeat.index : null });
    const chain = await verifyChain(log);
    return json({ verdict, entry, repeat, chain, log });
  }

  if (path.endsWith('/log-verify')) {
    const log = Array.isArray(body.log) ? body.log : [];
    return json(await verifyChain(log));
  }

  if (path.endsWith('/pack')) {
    if (!body.verdict) return json({ error: 'verdict is required' }, 400);
    return json(buildPack({ verdict: body.verdict, entry: body.entry || null, chain: body.chain || null, merchant: body.merchant || {} }));
  }

  return json({ error: 'unknown endpoint', endpoints: ['/api/ingest', '/api/verify', '/api/agent', '/api/adjudicate', '/api/log-verify', '/api/pack', '/api/health'] }, 404);
};

export const config = { path: ['/api/ingest', '/api/verify', '/api/agent', '/api/adjudicate', '/api/log-verify', '/api/pack', '/api/health'] };
