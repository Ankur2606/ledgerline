// Builds the demo statements and the labelled eval set.
// Everything here is synthetic: invented customers, invented references, one
// fictional business ("Kettle & Co", a coffee brand in Bengaluru).
import { writeFileSync, mkdirSync } from 'node:fs';
import { formatINR } from '../core/normalize.mjs';

let seed = 20261101;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

const FIRST = ['SNEHA', 'ARJUN', 'PRIYA', 'RAHUL', 'MEERA', 'VIKRAM', 'ANITA', 'KARTHIK', 'DIVYA', 'ROHIT', 'FARHAN', 'NEHA', 'SANJAY', 'POOJA', 'ADITYA', 'TARA', 'IMRAN', 'KAVYA', 'MANOJ', 'SHREYA', 'NIKHIL', 'RITIKA', 'ARAVIND', 'LATHA'];
const LAST = ['IYER', 'MEHTA', 'NAIR', 'SHARMA', 'KULKARNI', 'RAO', 'BOSE', 'PILLAI', 'SINGH', 'VERMA', 'KHAN', 'JOSHI', 'PATEL', 'REDDY', 'GUPTA', 'MENON', 'DESAI', 'CHATTERJEE'];
const VPAS = ['okhdfcbank', 'okicici', 'oksbi', 'ybl', 'paytm', 'okaxis'];

const utr = () => String(int(400000000000, 499999999999));
const person = () => `${pick(FIRST)} ${pick(LAST)}`;
const vpa = (name) => `${name.split(' ')[0].toLowerCase()}.${String(int(10, 99))}@${pick(VPAS)}`;

// Canonical ledger rows: one fictional business account, November 2026.
const rows = [];
let bal = 41275000;
function add(date, direction, rupees, narration, ref = '', extra = {}) {
  const paise = Math.round(rupees * 100);
  bal += direction === 'credit' ? paise : -paise;
  rows.push({ date, direction, paise, narration, ref, balance: bal, ...extra });
}

// --- the planted scenarios, first so their details stay exact ---------------
const SCEN = {
  refundOwed: { date: '2026-11-14', amount: 149900, name: 'SNEHA IYER', ref: '402318765401' },
  alreadyRefunded: { date: '2026-11-09', amount: 89900, name: 'ARJUN MEHTA', ref: '403198761234' },
  duplicate: { date: '2026-11-18', amount: 239900, name: 'PRIYA NAIR', refA: '402719854321', refB: '402719854399' },
  neverArrived: { date: '2026-11-20', amount: 129900, name: 'RAHUL SHARMA' },
  ambiguous: { dateA: '2026-11-05', dateB: '2026-11-07', amount: 64900, nameA: 'MEERA KULKARNI', nameB: 'MEERA RAO' },
  landedQuestion: { date: '2026-11-21', amount: 319900, name: 'VIKRAM REDDY', ref: '402887341220' },
};

add(SCEN.refundOwed.date, 'credit', 1499, `UPI-${vpa(SCEN.refundOwed.name)}-${SCEN.refundOwed.ref}-KETTLE AND CO-ORDER 8841-PAYMENT FROM PHONEPE`, SCEN.refundOwed.ref);
add(SCEN.alreadyRefunded.date, 'credit', 899, `UPI-${vpa(SCEN.alreadyRefunded.name)}-${SCEN.alreadyRefunded.ref}-KETTLE AND CO-ORDER 8790`, SCEN.alreadyRefunded.ref);
add('2026-11-11', 'debit', 899, `UPI-REFUND-ORDER 8790-${SCEN.alreadyRefunded.ref}-RETURN OF FAILED ORDER`, SCEN.alreadyRefunded.ref);
add(SCEN.duplicate.date, 'credit', 2399, `UPI-${vpa(SCEN.duplicate.name)}-${SCEN.duplicate.refA}-KETTLE AND CO-ORDER 8902`, SCEN.duplicate.refA);
add(SCEN.duplicate.date, 'credit', 2399, `UPI-${vpa(SCEN.duplicate.name)}-${SCEN.duplicate.refB}-KETTLE AND CO-ORDER 8902`, SCEN.duplicate.refB);
add(SCEN.ambiguous.dateA, 'credit', 649, `UPI-${vpa(SCEN.ambiguous.nameA)}-${utr()}-KETTLE AND CO-ORDER 8712`);
add(SCEN.ambiguous.dateB, 'credit', 649, `UPI-${vpa(SCEN.ambiguous.nameB)}-${utr()}-KETTLE AND CO-ORDER 8721`);
add(SCEN.landedQuestion.date, 'credit', 3199, `UPI-${vpa(SCEN.landedQuestion.name)}-${SCEN.landedQuestion.ref}-KETTLE AND CO-ORDER 8919`, SCEN.landedQuestion.ref);

// --- filler activity so the ledger looks like a real month ------------------
const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`);
for (const date of days) {
  if (['2026-11-09', '2026-11-14', '2026-11-18', '2026-11-21', '2026-11-05', '2026-11-07'].includes(date)) continue;
  for (let k = 0; k < 3; k++) {
    const name = person();
    // Filler amounts deliberately avoid every amount the planted cases use, so
    // the eval measures matching rather than luck.
    const amt = pick([399, 449, 549, 599, 749, 1049, 1249, 1749, 1999, 2899, 3499]);
    add(date, 'credit', amt, `UPI-${vpa(name)}-${utr()}-KETTLE AND CO-ORDER ${int(8200, 8999)}`);
  }
}
add('2026-11-02', 'debit', 4500, 'GST PAYMENT NOV 2026 CHALLAN CIN 261102000451', '');
add('2026-11-03', 'debit', 1299, 'UPI-REFUND-ORDER 8651-400911223344-CUSTOMER REQUEST', '400911223344');
add('2026-11-06', 'debit', 849, 'UPI-REFUND-ORDER 8663-400944556677-DAMAGED IN TRANSIT', '400944556677');
add('2026-11-12', 'debit', 23900, 'PAYOUT-SETTLEMENT FEE NOV W1', '');
add('2026-11-16', 'debit', 1575, 'UPI-REFUND-ORDER 8867-402100998877-WRONG ITEM', '402100998877');
add('2026-11-19', 'debit', 18900, 'PACKAGING SUPPLIES-SRI VENKATESWARA ENTERPRISES', '');
add('2026-11-24', 'debit', 2499, 'UPI-REFUND-ORDER 8891-402766112233-ORDER CANCELLED BY CUSTOMER', '402766112233');
add('2026-11-26', 'debit', 899, 'UPI-REFUND-ORDER 8899-402811445566-OUT OF STOCK', '402811445566');
add('2026-11-28', 'debit', 6400, 'ELECTRICITY BILL BESCOM NOV 2026', '');
rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const dmyDash = (iso) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;
const amt = (paise) => (paise / 100).toFixed(2);
const esc = (s) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);

function renderHdfc() {
  const head = ['Date', 'Narration', 'Chq./Ref.No.', 'Value Dt', 'Withdrawal Amt.', 'Deposit Amt.', 'Closing Balance'];
  const body = rows.map((r) => [dmy(r.date), esc(r.narration), r.ref || '-', dmy(r.date),
    r.direction === 'debit' ? amt(r.paise) : '', r.direction === 'credit' ? amt(r.paise) : '', amt(r.balance)]);
  return [head, ...body].map((r) => r.join(',')).join('\n') + '\n';
}
function renderIcici() {
  const head = ['S No.', 'Value Date', 'Transaction Date', 'Cheque Number', 'Transaction Remarks', 'Withdrawal Amount (INR )', 'Deposit Amount (INR )', 'Balance (INR )'];
  const body = rows.map((r, i) => [i + 1, dmy(r.date), dmy(r.date), r.ref || '', esc(r.narration),
    r.direction === 'debit' ? amt(r.paise) : '', r.direction === 'credit' ? amt(r.paise) : '', amt(r.balance)]);
  return 'Your Account Number: XXXXXXXX4471\nStatement of transactions from 01/11/2026 to 30/11/2026\n\n' +
    [head, ...body].map((r) => r.join(',')).join('\n') + '\n';
}
function renderSbi() {
  const head = ['Txn Date', 'Value Date', 'Description', 'Ref No./Cheque No.', 'Debit', 'Credit', 'Balance'];
  const body = rows.map((r) => [dmyDash(r.date), dmyDash(r.date), esc(r.narration), r.ref || '',
    r.direction === 'debit' ? amt(r.paise) : '', r.direction === 'credit' ? amt(r.paise) : '', amt(r.balance)]);
  return [head, ...body].map((r) => r.join(',')).join('\n') + '\n';
}
function renderPhonePe() {
  const head = ['Date', 'Transaction Details', 'Type', 'Amount', 'Transaction ID'];
  const body = rows.map((r) => [r.date, esc(r.narration), r.direction === 'debit' ? 'DEBIT' : 'CREDIT',
    (r.direction === 'debit' ? '-' : '') + amt(r.paise), r.ref || utr()]);
  return [head, ...body].map((r) => r.join(',')).join('\n') + '\n';
}

mkdirSync('data/statements', { recursive: true });
mkdirSync('data/eval', { recursive: true });
const formats = {
  'hdfc-current-nov2026.csv': renderHdfc(),
  'icici-current-nov2026.csv': renderIcici(),
  'sbi-current-nov2026.csv': renderSbi(),
  'phonepe-merchant-nov2026.csv': renderPhonePe(),
};
for (const [name, text] of Object.entries(formats)) writeFileSync(`data/statements/${name}`, text);

// --- labelled eval cases ---------------------------------------------------
// Each case carries the verdict a careful human would give against this ledger.
const s = SCEN;
const cases = [];
let n = 0;
const addCase = (text, expected, note, lang) => {
  n++;
  cases.push({ id: `c${String(n).padStart(3, '0')}`, text, expected, note, lang: lang || (/rupaye|kat gaye|mila|karo|kya/.test(text) ? 'hinglish' : 'en') });
};

function variants({ amount, prettyDate, ref, subject }) {
  const amt = amount / 100;
  return [
    `I paid ${formatINR(amount)} on ${prettyDate} but the order failed. Please refund. UTR ${ref}`,
    `Hi, my payment of ₹${amt} on ${prettyDate} did not complete but money got debited. Reference ${ref}`,
    `${amt} rupaye ${prettyDate} ko kat gaye, order fail ho gaya, paisa wapas nahi aaya. UTR ${ref}`,
    `${amt} ka payment ${prettyDate} ko kiya tha, confirm nahi hua. Ref ${ref}`,
    `Payment failed on ${prettyDate}, amount ₹${amt}, UTR ${ref}. The order never confirmed.`,
    `Order ${subject} did not go through. I was charged ₹${amt} on ${prettyDate}, reference ${ref}. Please look into it.`,
    `Sir/Madam, ₹${amt} debited on ${prettyDate} for order ${subject}, payment status shows failed. UTR ${ref}. Kindly refund.`,
    `${prettyDate} ko ${amt} rupees ka transaction fail hua, paisa kata gaya. Ref ${ref}. Refund kab aayega?`,
  ];
}

for (const [key, spec] of Object.entries({
  refund_owed: { amount: s.refundOwed.amount, prettyDate: '14 Nov 2026', ref: s.refundOwed.ref, subject: '8841' },
  already_refunded: { amount: s.alreadyRefunded.amount, prettyDate: '9 Nov 2026', ref: s.alreadyRefunded.ref, subject: '8790' },
  duplicate_received: { amount: s.duplicate.amount, prettyDate: '18 Nov 2026', ref: s.duplicate.refA, subject: '8902' },
  no_payment_in_ledger: { amount: s.neverArrived.amount, prettyDate: '20 Nov 2026', ref: '403199887766', subject: '8890' },
  outside_statement_window: { amount: 159900, prettyDate: '2 Dec 2026', ref: '404111223344', subject: '8930' },
})) {
  for (const text of variants(spec)) addCase(text, key, key);
}

// A customer asking whether the money arrived, rather than complaining.
for (const text of [
  'I paid 3199 on 21 Nov 2026, did you receive it? UTR 402887341220',
  '3199 ka payment kiya 21 Nov ko, aapko mila? ref 402887341220',
  'Did my payment of ₹3199 on 21 Nov go through? Ref 402887341220',
  'Just checking: ₹3,199 sent on 21 Nov 2026, UTR 402887341220. Has it reached you?',
  'Payment status please. ₹3199, 21 Nov, ref 402887341220.',
]) addCase(text, 'payment_landed', 'landed_question');

// Two entries of the same amount, no date and no reference: a person has to pick.
for (const text of [
  'I paid 649 but the order failed, refund please. I do not have the UTR handy.',
  '649 rupaye kat gaye the order fail hua, refund karo',
  'Payment of ₹649 failed, please refund',
  'My ₹649 payment did not work, please refund it',
]) addCase(text, 'needs_human_review', 'ambiguous');

// Refunds that were already sent out of this account.
for (const [amount, date, ref, subject] of [
  [129900, '3 Nov 2026', '400911223344', '8651'],
  [84900, '6 Nov 2026', '400944556677', '8663'],
  [157500, '16 Nov 2026', '402100998877', '8867'],
]) {
  for (const text of [
    `You told me order ${subject} was refunded on ${date} but I have not received ₹${amount / 100}. Ref ${ref}`,
    `${subject} ka refund ${date} ko bola tha, ${amount / 100} rupaye abhi tak nahi aaye. Ref ${ref}`,
  ]) addCase(text, 'already_refunded', 'refund_sent');
}

// Amounts that exist in the ledger only as money going out, never as a payment in.
for (const [amount, date, note] of [
  [450000, '2 Nov 2026', 'gst_debit'],
  [640000, '28 Nov 2026', 'electricity_debit'],
  [3990000, '19 Nov 2026', 'supplier_debit'],
]) {
  for (const text of [
    `I paid ₹${amount / 100} on ${date} and the order never came, please refund`,
    `${date} ko ${amount / 100} rupaye diye the, order nahi aaya, refund chahiye`,
  ]) addCase(text, 'no_payment_in_ledger', note);
}

// Amounts that appear nowhere in the ledger at all.
for (const [amount, date] of [[219900, '17 Nov 2026'], [79900, '22 Nov 2026'], [499900, '25 Nov 2026']]) {
  for (const text of [
    `I paid ₹${amount / 100} on ${date}, order failed, refund please`,
    `${date} ko ${amount / 100} ka payment fail hua, paisa kat gaya`,
  ]) addCase(text, 'no_payment_in_ledger', 'absent_amount');
}

writeFileSync('data/eval/cases.json', JSON.stringify(cases, null, 2));
console.log(`statements: ${Object.keys(formats).join(', ')}`);
console.log(`rows per statement: ${rows.length}`);
console.log(`eval cases: ${cases.length}`);
