// Tool definitions for the MCP server. The descriptions are the contract: they
// are what an agent reads before deciding to call anything.
import { ingest, verify, findPayment } from '../core/ledger.mjs';
import { appendEntry, verifyChain, findRepeat } from '../core/claimlog.mjs';
import { formatINR } from '../core/normalize.mjs';
import { RBI_CIRCULAR } from '../core/rules.mjs';

export const TOOL_DEFS = [
  {
    name: 'ingest_statement',
    description: 'Load a bank or payment-app statement export (CSV) so claims can be checked against it. Auto-detects HDFC, ICICI, SBI and PhonePe layouts and normalises dates, amounts and payment references. Returns a ledger_id plus what the statement covers. Call this once per conversation, then reuse the ledger_id.',
    inputSchema: {
      type: 'object',
      properties: {
        statement_csv: { type: 'string', description: 'Raw CSV text of the statement export. Omit it and pass statement_ref when the export was attached to the conversation.' },
        statement_ref: { type: 'string', description: "Use 'attached' when the statement export was provided in the conversation instead of inline." },
        label: { type: 'string', description: 'Optional label, e.g. the account or month it covers.' },
      },
      required: [],
    },
  },
  {
    name: 'verify_claim',
    description: 'Decide whether a customer payment claim is supported by the ledger, and what to do next. Returns a verdict (payment_landed, refund_owed, already_refunded, duplicate_received, no_payment_in_ledger, outside_statement_window, needs_human_review), the statement rows used as evidence, the reasoning, the next action, and a ready reply in English and Hinglish. Never states that money moved without a row to back it.',
    inputSchema: {
      type: 'object',
      properties: {
        ledger_id: { type: 'string', description: 'Ledger id returned by ingest_statement.' },
        claim: { type: 'string', description: 'The customer message, verbatim. Hindi, Hinglish and English all work.' },
        as_of: { type: 'string', description: 'Optional ISO date to treat as today, for turnaround-time maths.' },
      },
      required: ['ledger_id', 'claim'],
    },
  },
  {
    name: 'find_payment',
    description: 'Search the ledger for candidate rows for a payment, without deciding anything. Use it when a claim is ambiguous, when you want to show a person the options, or when the customer gives a reference but no amount.',
    inputSchema: {
      type: 'object',
      properties: {
        ledger_id: { type: 'string' },
        query: { type: 'string', description: 'Amount, date, reference, customer name, or a mix.' },
        limit: { type: 'number', description: 'How many candidates to return, default 5.' },
      },
      required: ['ledger_id', 'query'],
    },
  },
  {
    name: 'adjudicate_claim',
    description: 'Same decision as verify_claim, then record it in a hash chained claim log so the case can be proven later and repeat claims can be spotted. Returns the verdict, the log entry with its hash, any earlier claim for the same amount and date, and the chain state. Use this instead of verify_claim whenever the answer may be acted on or disputed.',
    inputSchema: {
      type: 'object',
      properties: {
        ledger_id: { type: 'string' },
        claim: { type: 'string', description: 'The customer message, verbatim.' },
        as_of: { type: 'string', description: 'Optional ISO date to treat as today.' },
      },
      required: ['ledger_id', 'claim'],
    },
  },
  {
    name: 'verify_claim_log',
    description: 'Check a claim log has not been edited. Walks the hash chain and returns whether it verifies, how many entries it has, and the head hash.',
    inputSchema: { type: 'object', properties: { ledger_id: { type: 'string' } }, required: ['ledger_id'] },
  },
  {
    name: 'ledger_stats',
    description: 'What this ledger can answer: number of rows, date coverage, totals in and out, and the formats it recognises. Call it before answering questions about a period the statement may not cover.',
    inputSchema: { type: 'object', properties: { ledger_id: { type: 'string' } }, required: ['ledger_id'] },
  },
];

export function createStore() {
  const ledgers = new Map();
  let seq = 0;
  return {
    put(ledger, label) {
      seq += 1;
      const id = `${ledger.id}-${seq}`;
      ledgers.set(id, { ledger, label: label || null, loadedAt: new Date().toISOString(), log: [] });
      if (ledgers.size > 50) ledgers.delete(ledgers.keys().next().value);
      return id;
    },
    get(id) { return ledgers.get(id) || null; },
    size() { return ledgers.size; },
  };
}

export function callTool(name, args = {}, store) {
  if (name === 'ingest_statement') {
    if (!args.statement_csv) return { error: 'statement_csv is required', hint: "pass statement_csv, or statement_ref: 'attached' when the export is in the conversation" };
    const ledger = ingest(String(args.statement_csv), { source: args.label || 'mcp' });
    if (!ledger.ok) return { error: 'could not read that statement', detail: ledger.error, warnings: ledger.warnings };
    const ledger_id = store.put(ledger, args.label);
    return {
      ledger_id,
      format: ledger.format,
      rows: ledger.stats.rows,
      covers: ledger.coverage,
      totals: { in: ledger.stats.creditTotalText, out: ledger.stats.debitTotalText },
      warnings: ledger.warnings,
      next: 'Call verify_claim with the customer message and this ledger_id.',
    };
  }
  if (name === 'verify_claim') {
    const entry = store.get(args.ledger_id);
    if (!entry) return { error: 'unknown ledger_id', hint: 'Call ingest_statement first.' };
    if (!args.claim) return { error: 'claim is required' };
    return verify(entry.ledger, String(args.claim), { asOf: args.as_of });
  }
  if (name === 'find_payment') {
    const entry = store.get(args.ledger_id);
    if (!entry) return { error: 'unknown ledger_id', hint: 'Call ingest_statement first.' };
    return { candidates: findPayment(entry.ledger, String(args.query || ''), { limit: args.limit || 5 }) };
  }
  if (name === 'adjudicate_claim') {
    const entry = store.get(args.ledger_id);
    if (!entry) return { error: 'unknown ledger_id', hint: 'Call ingest_statement first.' };
    if (!args.claim) return { error: 'claim is required' };
    const verdict = verify(entry.ledger, String(args.claim), { asOf: args.as_of });
    const repeat = findRepeat(entry.log, verdict.claim);
    return appendEntry(entry.log, verdict, { repeatOf: repeat ? repeat.index : null }).then(async (logged) => ({
      verdict,
      entry: logged,
      repeat,
      chain: await verifyChain(entry.log),
    }));
  }
  if (name === 'verify_claim_log') {
    const entry = store.get(args.ledger_id);
    if (!entry) return { error: 'unknown ledger_id', hint: 'Call ingest_statement first.' };
    return verifyChain(entry.log || []);
  }
  if (name === 'ledger_stats') {
    const entry = store.get(args.ledger_id);
    if (!entry) return { error: 'unknown ledger_id', hint: 'Call ingest_statement first.' };
    return {
      ledger_id: args.ledger_id,
      label: entry.label,
      format: entry.ledger.format,
      rows: entry.ledger.stats.rows,
      covers: entry.ledger.coverage,
      money_in: entry.ledger.stats.creditTotalText,
      money_out: entry.ledger.stats.debitTotalText,
      warnings: entry.ledger.warnings,
      turnaround_rules: `${RBI_CIRCULAR.ref} (${RBI_CIRCULAR.title}), effective ${RBI_CIRCULAR.effective}`,
    };
  }
  return { error: `unknown tool: ${name}` };
}

export function describeVerdict(v) {
  const ev = v.evidence?.[0];
  const lines = [`Verdict: ${v.status} (${v.label}), confidence ${v.confidence}.`];
  if (ev) lines.push(`Evidence: ${ev.date} ${ev.direction} ${ev.amountText} "${ev.narration}"${ev.reference ? ` ref ${ev.reference}` : ''}.`);
  if (v.turnaround) lines.push(`Rule: ${v.turnaround.clause}. Deadline ${v.turnaround.deadline}.`);
  if (v.nextAction) lines.push(`Next: ${v.nextAction}`);
  return lines.join('\n');
}
