import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ingest, verify } from '../core/ledger.mjs';
import { parseAmount, parseDate, formatINR, extractRefs } from '../core/normalize.mjs';
import { parseClaim } from '../core/claim.mjs';

const statement = readFileSync('data/statements/hdfc-current-nov2026.csv', 'utf8');
const ledger = ingest(statement);
const AS_OF = '2026-12-01';

test('amounts parse in the shapes Indian statements use', () => {
  assert.equal(parseAmount('1,234.50'), 123450);
  assert.equal(parseAmount('₹ 299'), 29900);
  assert.equal(parseAmount('(2,000.00)'), -200000);
  assert.equal(parseAmount('1,000.00 Dr'), -100000);
  assert.equal(parseAmount(''), null);
  assert.equal(formatINR(123456789), '₹12,34,567.89');
});

test('dates parse day-first, and refuse impossible ones', () => {
  assert.equal(parseDate('12/11/2026'), '2026-11-12');
  assert.equal(parseDate('2026-11-12'), '2026-11-12');
  assert.equal(parseDate('05-Nov-2026'), '2026-11-05');
  assert.equal(parseDate('31/02/2026'), null);
});

test('references come out of a narration', () => {
  const refs = extractRefs('UPI-sneha.17@ybl-402318765401-KETTLE AND CO');
  assert.deepEqual(refs.utr, ['402318765401']);
  assert.deepEqual(refs.vpa, ['sneha.17@ybl']);
});

test('statement ingests with coverage and totals', () => {
  assert.equal(ledger.ok, true);
  assert.equal(ledger.format, 'hdfc');
  assert.ok(ledger.rows.length > 50);
  assert.equal(ledger.coverage.from, '2026-11-01');
  assert.equal(ledger.coverage.to, '2026-11-30');
});

test('a failed order whose money arrived is a refund owed', () => {
  const v = verify(ledger, 'I paid ₹1,499 on 14 Nov 2026 but the order failed. UTR 402318765401', { asOf: AS_OF });
  assert.equal(v.status, 'refund_owed');
  assert.equal(v.evidence.length, 1);
  assert.equal(v.evidence[0].reference, '402318765401');
  assert.equal(v.requiresHuman, true);
});

test('a payment that never reached the ledger does not produce a refund', () => {
  const v = verify(ledger, 'I paid ₹1,299 on 20 Nov 2026, order failed, refund please. UTR 403199887766', { asOf: AS_OF });
  assert.equal(v.status, 'no_payment_in_ledger');
  assert.equal(v.requiresHuman, false);
  assert.match(v.turnaround.deadline, /^2026-11-2\d$/);
});

test('a claim past the statement end is refused, not guessed', () => {
  const v = verify(ledger, 'payment of 1599 failed on 2 Dec 2026, refund', { asOf: AS_OF });
  assert.equal(v.status, 'outside_statement_window');
  assert.equal(v.evidence.length, 0);
});

test('a payment and its refund read as already refunded', () => {
  const v = verify(ledger, 'you said order 8790 was refunded but I have not received ₹899. Ref 403198761234', { asOf: AS_OF });
  assert.equal(v.status, 'already_refunded');
  assert.equal(v.evidence.length, 2);
});

test('two identical payments the same day read as a duplicate', () => {
  const v = verify(ledger, 'i was charged twice, 2399 each, on 18 Nov 2026. Ref 402719854321', { asOf: AS_OF });
  assert.equal(v.status, 'duplicate_received');
});

test('an amount that only exists as money going out is not a payment in', () => {
  const v = verify(ledger, 'I paid ₹4,500 on 2 Nov 2026 and the order never came', { asOf: AS_OF });
  assert.equal(v.status, 'no_payment_in_ledger');
});

test('claims parse out amount, date and failure language', () => {
  const c = parseClaim('bhai 299 rupaye kat gaye blinkit pe kal, order fail ho gaya', { asOf: '2026-11-13' });
  assert.equal(c.amount, 29900);
  assert.equal(c.dateHint, '2026-11-12');
  assert.equal(c.claimsFailure, true);
  assert.equal(c.language, 'hinglish');
});

test('a reference quoted in the claim is not mistaken for an amount', () => {
  const c = parseClaim('order 8841 payment failed, 1299 rupees', { asOf: AS_OF });
  assert.equal(c.amount, 129900);
});
