import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ingest, verify } from '../core/ledger.mjs';
import { appendEntry, verifyChain, findRepeat, GENESIS, sha256Hex } from '../core/claimlog.mjs';
import { buildPack } from '../core/pack.mjs';

const ledger = ingest(readFileSync('data/statements/hdfc-current-nov2026.csv', 'utf8'));
const AS_OF = '2026-12-01';
const owed = 'I paid ₹1,499 on 14 Nov 2026 but the order failed. Please refund. UTR 402318765401';

test('the chain links each entry to the one before it', async () => {
  const log = [];
  const v = verify(ledger, owed, { asOf: AS_OF });
  const a = await appendEntry(log, v, { at: '2026-12-01T10:00:00Z' });
  const b = await appendEntry(log, v, { at: '2026-12-01T10:05:00Z' });
  assert.equal(a.prev, GENESIS);
  assert.equal(b.prev, a.hash);
  const chain = await verifyChain(log);
  assert.equal(chain.ok, true);
  assert.equal(chain.entries, 2);
});

test('editing a recorded verdict breaks the chain', async () => {
  const log = [];
  const v = verify(ledger, owed, { asOf: AS_OF });
  await appendEntry(log, v, { at: '2026-12-01T10:00:00Z' });
  await appendEntry(log, v, { at: '2026-12-01T10:05:00Z' });
  log[0].status = 'payment_landed';
  const chain = await verifyChain(log);
  assert.equal(chain.ok, false);
  assert.equal(chain.at, 0);
  assert.match(chain.why, /hash/);
});

test('the same claim twice is flagged as a repeat', async () => {
  const log = [];
  const v = verify(ledger, owed, { asOf: AS_OF });
  await appendEntry(log, v, { at: '2026-12-01T10:00:00Z' });
  const again = verify(ledger, owed, { asOf: AS_OF });
  const repeat = findRepeat(log, again.claim);
  assert.equal(repeat.index, 0);
  assert.equal(repeat.identical, true);
});

test('a different amount is not a repeat', async () => {
  const log = [];
  await appendEntry(log, verify(ledger, owed, { asOf: AS_OF }), { at: '2026-12-01T10:00:00Z' });
  const other = verify(ledger, '₹1,299 paid on 20 Nov 2026, order failed. UTR 403199887766', { asOf: AS_OF });
  assert.equal(findRepeat(log, other.claim), null);
});

test('liability says who owes what', () => {
  const owedV = verify(ledger, owed, { asOf: AS_OF });
  assert.equal(owedV.liability.party, 'the business');
  assert.equal(owedV.liability.amount, 149900);
  const missing = verify(ledger, '₹1,299 paid on 20 Nov 2026, order failed. UTR 403199887766', { asOf: AS_OF });
  assert.equal(missing.liability.party, "the customer's bank");
  assert.equal(missing.liability.deadline, missing.turnaround.deadline);
  const refunded = verify(ledger, 'you said order 8790 was refunded but ₹899 never came. Ref 403198761234', { asOf: AS_OF });
  assert.equal(refunded.liability.party, 'nobody');
});

test('an evidence pack carries the verdict, the row and the hash', async () => {
  const log = [];
  const v = verify(ledger, owed, { asOf: AS_OF });
  const entry = await appendEntry(log, v, { at: '2026-12-01T10:00:00Z' });
  const chain = await verifyChain(log);
  const pack = buildPack({ verdict: v, entry, chain, merchant: { name: 'Kettle & Co' } });
  assert.match(pack.markdown, /refund_owed/);
  assert.match(pack.markdown, /402318765401/);
  assert.match(pack.markdown, new RegExp(entry.hash.slice(0, 12)));
  assert.equal(pack.json.entry.hash, entry.hash);
  // The RBI turnaround rule only enters the pack when it is the thing that decides
  // who owes the money: a merchant refund does not, a failed payment does.
  const missing = verify(ledger, '₹1,299 paid on 20 Nov 2026, order failed. UTR 403199887766', { asOf: AS_OF });
  const missingPack = buildPack({ verdict: missing, entry: null, chain: null, merchant: { name: 'Kettle & Co' } });
  assert.match(missingPack.markdown, /RBI\/2019-20\/67/);
  assert.match(missingPack.markdown, /the customer's bank/);
});

test('sha256 matches a known digest', async () => {
  assert.equal((await sha256Hex('abc')).slice(0, 16), 'ba7816bf8f01cfea');
});
