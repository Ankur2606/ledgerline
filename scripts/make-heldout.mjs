// A held-out set, written after the engine was tuned, to check the tuning did not
// just memorise the first set. Different month, different amounts, different
// phrasing style: short messages, typos, and no UTR in most cases.
import { writeFileSync } from 'node:fs';

let seed = 777001;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const FIRST = ['SAMEER', 'RITU', 'ANAND', 'JAYA', 'KIRAN', 'MOHIT', 'SNEHA', 'TANVI', 'UMESH', 'ZARA', 'VIVEK', 'ASHA'];
const LAST = ['BHAT', 'SETHI', 'MOHAN', 'RATHORE', 'DUTTA', 'SHEIKH', 'GOWDA', 'BANSAL'];
const VPAS = ['okhdfcbank', 'okaxis', 'ybl', 'paytm', 'oksbi'];
const utr = () => String(int(410000000000, 419999999999));
const person = () => `${pick(FIRST)} ${pick(LAST)}`;
const vpa = (n) => `${n.split(' ')[0].toLowerCase()}${int(100, 999)}@${pick(VPAS)}`;
const amt = (p) => (p / 100).toFixed(2);
const dmy = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const rows = [];
let bal = 28940000;
const add = (date, direction, paise, narration, ref = '') => {
  bal += direction === 'credit' ? paise : -paise;
  rows.push({ date, direction, paise, narration, ref, balance: bal });
};

const S = {
  owed: { date: '2026-12-04', paise: 189900, name: 'SAMEER BHAT', ref: '411882340012' },
  refunded: { date: '2026-12-02', paise: 74900, name: 'RITU SETHI', ref: '411772003344' },
  duplicate: { date: '2026-12-08', paise: 429900, name: 'ANAND MOHAN', refA: '412199004411', refB: '412199004455' },
  landed: { date: '2026-12-09', paise: 259900, name: 'JAYA RATHORE', ref: '412233110099' },
  ambiguousA: { date: '2026-12-05', paise: 99900, name: 'KIRAN DUTTA' },
  ambiguousB: { date: '2026-12-06', paise: 99900, name: 'KIRAN SHEIKH' },
};
add(S.owed.date, 'credit', S.owed.paise, `UPI-${vpa(S.owed.name)}-${S.owed.ref}-KETTLE AND CO-ORDER 9012`, S.owed.ref);
add(S.refunded.date, 'credit', S.refunded.paise, `UPI-${vpa(S.refunded.name)}-${S.refunded.ref}-KETTLE AND CO-ORDER 9004`, S.refunded.ref);
add('2026-12-03', 'debit', S.refunded.paise, `UPI-REFUND-ORDER 9004-${S.refunded.ref}-REVERSAL OF FAILED ORDER`, S.refunded.ref);
add(S.duplicate.date, 'credit', S.duplicate.paise, `UPI-${vpa(S.duplicate.name)}-${S.duplicate.refA}-KETTLE AND CO-ORDER 9031`, S.duplicate.refA);
add(S.duplicate.date, 'credit', S.duplicate.paise, `UPI-${vpa(S.duplicate.name)}-${S.duplicate.refB}-KETTLE AND CO-ORDER 9031`, S.duplicate.refB);
add(S.landed.date, 'credit', S.landed.paise, `UPI-${vpa(S.landed.name)}-${S.landed.ref}-KETTLE AND CO-ORDER 9038`, S.landed.ref);
add(S.ambiguousA.date, 'credit', S.ambiguousA.paise, `UPI-${vpa(S.ambiguousA.name)}-${utr()}-KETTLE AND CO-ORDER 9019`);
add(S.ambiguousB.date, 'credit', S.ambiguousB.paise, `UPI-${vpa(S.ambiguousB.name)}-${utr()}-KETTLE AND CO-ORDER 9022`);
add('2026-12-10', 'debit', 94900, 'UPI-REFUND-ORDER 9041-412288776655-CUSTOMER CHANGED MIND', '412288776655');
add('2026-12-11', 'debit', 512000, 'RENT DECEMBER 2026-KORAMANGALA UNIT', '');
for (let d = 1; d <= 12; d++) {
  const date = `2026-12-${String(d).padStart(2, '0')}`;
  for (let k = 0; k < 3; k++) {
    const n = person();
    add(date, 'credit', pick([399, 549, 749, 1049, 1249, 1499, 1749, 2249]) * 100, `UPI-${vpa(n)}-${utr()}-KETTLE AND CO-ORDER ${int(9000, 9099)}`);
  }
}
rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

const esc = (s) => (/[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const hdfc = ['Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
  ...rows.map((r) => [dmy(r.date), esc(r.narration), r.ref || '-', dmy(r.date),
    r.direction === 'debit' ? amt(r.paise) : '', r.direction === 'credit' ? amt(r.paise) : '', amt(r.balance)].join(','))].join('\n') + '\n';
const sbi = ['Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance',
  ...rows.map((r) => [`${r.date.slice(8, 10)}-${r.date.slice(5, 7)}-${r.date.slice(0, 4)}`, `${r.date.slice(8, 10)}-${r.date.slice(5, 7)}-${r.date.slice(0, 4)}`,
    esc(r.narration), r.ref || '', r.direction === 'debit' ? amt(r.paise) : '', r.direction === 'credit' ? amt(r.paise) : '', amt(r.balance)].join(','))].join('\n') + '\n';

const cases = [];
let n = 0;
const addCase = (text, expected, note) => { n++; cases.push({ id: `h${String(n).padStart(3, '0')}`, text, expected, note }); };

for (const t of [
  'order 9012 never came, 1899 cut from my account on 4 dec',
  'maine 4 dec ko 1899 bheja tha order fail hua, refund do',
  '₹1899 debited 04/12/2026, no order confirmation received. UTR 411882340012',
  'paid 1899 on 4th December, order did not go through, please return my money',
]) addCase(t, 'refund_owed', 'owed');

for (const t of [
  'refund of 749 was promised on 3 dec, still nothing in my account. UTR 411772003344',
  '749 ka refund 3 dec ko bola tha, nahi aaya abhi tak',
  'you said order 9004 refunded on 3 Dec but money not credited. ref 411772003344',
]) addCase(t, 'already_refunded', 'refunded');

for (const t of [
  'i was charged twice, 4299 each, on 8 december. UTRs 412199004411 and 412199004455',
  '4299 do baar kat gaya 8 dec ko, ek wapas karo',
  'Two debits of ₹4299 on 08/12/2026 for the same order. Ref 412199004411',
]) addCase(t, 'duplicate_received', 'duplicate');

for (const t of [
  'did you get 2599 sent on 9 dec? ref 412233110099',
  '2599 9 dec ko bheja, mila kya? UTR 412233110099',
]) addCase(t, 'payment_landed', 'landed');

for (const t of [
  'i paid 999, it failed, refund please. no utr',
  '999 rupaye kat gaye the, order fail, refund karo (date yaad nahi)',
]) addCase(t, 'needs_human_review', 'ambiguous');

for (const t of [
  'my refund of 949 from order 9041 has not arrived. ref 412288776655',
  '949 ka refund order 9041 ka nahi aaya, 10 dec ko bola tha',
]) addCase(t, 'already_refunded', 'refund_sent');

for (const t of [
  'paid 5120 on 11 dec for order, no delivery, refund',
  '5120 rupaye 11 dec ko diye the order nahi aaya',
  'i paid 3349 on 7 dec, order failed, refund please',
  '3349 kat gaya 7 dec ko order fail, paisa wapas karo',
]) addCase(t, 'no_payment_in_ledger', 'absent');

for (const t of [
  'payment of 1599 failed on 20 dec, refund please',
  '20 dec ko 1599 kat gaya order fail hua',
]) addCase(t, 'outside_statement_window', 'beyond');

writeFileSync('data/statements/hdfc-current-dec2026.csv', hdfc);
writeFileSync('data/statements/sbi-current-dec2026.csv', sbi);
writeFileSync('data/eval/heldout.json', JSON.stringify(cases, null, 2));
console.log('heldout cases', cases.length, 'rows', rows.length);
