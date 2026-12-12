// Copies the isomorphic engine and the sample statements into public/ so the
// browser runs the same code the API and the MCP server run.
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';

mkdirSync('public/engine', { recursive: true });
mkdirSync('public/statements', { recursive: true });
for (const f of ['normalize.mjs', 'parse.mjs', 'claim.mjs', 'match.mjs', 'rules.mjs', 'verdict.mjs', 'ledger.mjs', 'claimlog.mjs', 'pack.mjs']) {
  cpSync(`core/${f}`, `public/engine/${f}`);
}
for (const f of readdirSync('data/statements')) cpSync(`data/statements/${f}`, `public/statements/${f}`);

const samples = JSON.parse(readFileSync('data/samples.json', 'utf8'));
writeFileSync('public/samples.json', JSON.stringify(samples, null, 2));
console.log('public/engine, public/statements, public/samples.json ready');
