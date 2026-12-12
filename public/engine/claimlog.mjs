// A tamper-evident record of every verdict.
// Each entry commits to the one before it, so editing history breaks the chain
// and anyone can check it later without trusting the tool that wrote it.
// Uses WebCrypto SHA-256: same code in the browser and in Node 20+.

export const GENESIS = '0000000000000000000000000000000000000000000000000000000000000000';

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function canonical(entry) {
  // Stable field order and no whitespace, so the same verdict always hashes the same.
  const { index, prev, at, status, confidence, claim, evidence, liability, turnaround, statement } = entry;
  return JSON.stringify({ index, prev, at, status, confidence, claim, evidence, liability, turnaround, statement });
}

export async function appendEntry(log, verdict, opts = {}) {
  const prev = log.length ? log[log.length - 1].hash : GENESIS;
  const at = opts.at || new Date().toISOString();
  const entry = {
    index: log.length,
    prev,
    at,
    status: verdict.status,
    confidence: verdict.confidence,
    claim: { text: verdict.claim?.text || '', amount: verdict.claim?.amount ?? null, date: verdict.claim?.date ?? null },
    evidence: (verdict.evidence || []).map((e) => ({ date: e.date, amount: e.amount, direction: e.direction, line: e.line, reference: e.reference || null, narration: e.narration })),
    liability: verdict.liability || null,
    turnaround: verdict.turnaround ? { deadline: verdict.turnaround.deadline, clause: verdict.turnaround.clause, compensation: verdict.turnaround.compensation?.amount ?? null } : null,
    statement: verdict.statement ? { id: verdict.statement.id, rows: verdict.statement.rows, coverage: verdict.statement.coverage } : null,
    repeatOf: opts.repeatOf ?? null,
  };
  entry.hash = await sha256Hex(canonical(entry));
  log.push(entry);
  return entry;
}

export async function verifyChain(log) {
  let prev = GENESIS;
  for (let i = 0; i < log.length; i++) {
    const e = log[i];
    if (e.index !== i) return { ok: false, at: i, why: 'index out of order' };
    if (e.prev !== prev) return { ok: false, at: i, why: 'previous hash does not match' };
    const expected = await sha256Hex(canonical(e));
    if (expected !== e.hash) return { ok: false, at: i, why: 'entry hash does not match its content' };
    prev = e.hash;
  }
  return { ok: true, entries: log.length, head: prev };
}

// The same customer claiming the same money twice is invisible to a stateless
// matcher and obvious in a log.
export function findRepeat(log, claim) {
  if (!claim?.amount) return null;
  const same = log.filter((e) => e.claim?.amount === claim.amount && e.claim?.date === claim.date);
  if (!same.length) return null;
  const prior = same[same.length - 1];
  const norm = (t) => String(t || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const sameWords = norm(prior.claim?.text) === norm(claim.text || claim.raw);
  return { index: prior.index, hash: prior.hash, status: prior.status, at: prior.at, identical: sameWords };
}
