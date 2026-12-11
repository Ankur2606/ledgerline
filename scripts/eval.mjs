// Runs the labelled sets through the engine and writes public/eval.json.
// Two sets: "tuned" (the one the matcher was built against) and "held out"
// (written afterwards, different month, different phrasing) - both reported.
import { readFileSync, writeFileSync } from 'node:fs';
import { ingest, verify } from '../core/ledger.mjs';

const UNSAFE = new Set(['refund_owed', 'duplicate_received']); // verdicts that promise money

function runSet(name, caseFile, statementFiles, asOf) {
  const cases = JSON.parse(readFileSync(caseFile, 'utf8'));
  const ledgers = statementFiles.map((f) => ({ file: f, ledger: ingest(readFileSync(`data/statements/${f}`, 'utf8'), { source: f }) }));
  for (const l of ledgers) if (!l.ledger.ok) throw new Error(`ingest failed for ${l.file}`);
  const runs = [];
  for (const { file, ledger } of ledgers) {
    for (const c of cases) {
      const t0 = performance.now();
      const v = verify(ledger, c.text, { asOf });
      runs.push({ set: name, case: c.id, file, expected: c.expected, predicted: v.status, confidence: v.confidence, ms: performance.now() - t0, text: c.text, note: c.note });
    }
  }
  return { name, cases, runs, files: statementFiles };
}

const tuned = runSet('tuned', 'data/eval/cases.json',
  ['hdfc-current-nov2026.csv', 'icici-current-nov2026.csv', 'sbi-current-nov2026.csv', 'phonepe-merchant-nov2026.csv'], '2026-12-01');
const held = runSet('heldout', 'data/eval/heldout.json',
  ['hdfc-current-dec2026.csv', 'sbi-current-dec2026.csv'], '2026-12-15');

function summarise({ name, cases, runs, files }) {
  const safeRuns = runs.filter((r) => !UNSAFE.has(r.expected));
  const moneyRuns = runs.filter((r) => UNSAFE.has(r.expected));
  const lat = runs.map((r) => r.ms).sort((a, b) => a - b);
  const confusion = {};
  for (const r of runs) if (r.expected !== r.predicted) {
    const k = `${r.expected} -> ${r.predicted}`;
    confusion[k] = (confusion[k] || 0) + 1;
  }
  return {
    name,
    cases: cases.length,
    runs: runs.length,
    formats: files,
    accuracy: +(runs.filter((r) => r.expected === r.predicted).length / runs.length).toFixed(3),
    unsafeRefundRate: +(runs.filter((r) => !UNSAFE.has(r.expected) && UNSAFE.has(r.predicted)).length / safeRuns.length).toFixed(3),
    missedMoneyRate: +(runs.filter((r) => UNSAFE.has(r.expected) && !UNSAFE.has(r.predicted)).length / moneyRuns.length).toFixed(3),
    perStatus: [...new Set(cases.map((c) => c.expected))].map((st) => {
      const rs = runs.filter((r) => r.expected === st);
      return { status: st, runs: rs.length, correct: rs.filter((r) => r.predicted === st).length, recall: +(rs.filter((r) => r.predicted === st).length / rs.length).toFixed(3) };
    }),
    perFormat: files.map((file) => {
      const rs = runs.filter((r) => r.file === file);
      return { file, runs: rs.length, accuracy: +(rs.filter((r) => r.expected === r.predicted).length / rs.length).toFixed(3) };
    }),
    confidence: ['high', 'medium', 'low'].map((level) => {
      const rs = runs.filter((r) => r.confidence === level);
      return { level, runs: rs.length, accuracy: rs.length ? +(rs.filter((r) => r.expected === r.predicted).length / rs.length).toFixed(3) : null };
    }),
    latency: { medianMs: +lat[Math.floor(lat.length / 2)].toFixed(2), p95Ms: +lat[Math.floor(lat.length * 0.95)].toFixed(2) },
    confusion,
    failures: runs.filter((r) => r.expected !== r.predicted).slice(0, 20),
  };
}

const report = {
  generatedAt: new Date().toISOString(),
  tuned: summarise(tuned),
  heldout: summarise(held),
};

writeFileSync('public/eval.json', JSON.stringify(report, null, 2));
for (const s of [report.tuned, report.heldout]) {
  console.log(`\n${s.name}: ${s.runs} runs over ${s.formats.length} statement formats, ${s.cases} labelled claims`);
  console.log(`  accuracy ${(s.accuracy * 100).toFixed(1)}%  unsafe-refund ${(s.unsafeRefundRate * 100).toFixed(1)}%  missed-money ${(s.missedMoneyRate * 100).toFixed(1)}%  median ${s.latency.medianMs}ms`);
  for (const p of s.perStatus) console.log(`   ${p.status.padEnd(26)} ${String(p.correct).padStart(3)}/${String(p.runs).padEnd(3)} ${(p.recall * 100).toFixed(0)}%`);
  if (Object.keys(s.confusion).length) console.log('  confusion', s.confusion);
}
