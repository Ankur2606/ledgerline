// A small tool-use loop, so the demo can show a real agent calling the tools
// rather than a canned transcript. Runs on Gemini's free tier; the whole app
// works without a key, this path is the extra.
import { TOOL_DEFS, createStore, callTool } from '../mcp/tools.mjs';
import { ingest } from './ledger.mjs';

const DEFAULT_MODELS = ['gemini-3.1-flash-lite', 'gemini-2.5-flash', 'gemini-2.0-flash'];

const SYSTEM = `You are the customer-support agent for Kettle & Co, a coffee brand in Bengaluru.
You answer payment complaints from the company's own bank statement, using the tools provided.
Rules:
- Never say money moved, failed, or was refunded unless a tool result shows a row that proves it.
- Always call ingest_statement once (statement_ref: "attached"), then verify_claim with the customer's message verbatim.
- If the verdict requires a human, say so plainly and do not promise the refund.
- Reply in the customer's language: Hinglish for Hinglish, English for English.
- Keep the reply under 80 words, quote the date, amount and reference.
- Do not repeat the statement text back; it is already attached.`;

function declarations() {
  return TOOL_DEFS.map((t) => ({ name: t.name, description: t.description, parameters: t.inputSchema }));
}

export async function runAgent({ statementText, message, asOf, apiKey, model }) {
  if (!apiKey) return { ok: false, error: 'no_model_key' };
  const store = createStore();
  const probe = ingest(statementText, { source: 'agent' });
  if (!probe.ok) return { ok: false, error: 'bad_statement' };
  const trace = [];
  const models = model ? [model] : DEFAULT_MODELS;
  const contents = [{
    role: 'user',
    parts: [{
      text: `Today is ${asOf}.\n\nCustomer message: ${message}\n\nThe merchant's statement export is below. Call ingest_statement with this text verbatim to load it, then verify_claim.\n\n<statement_export>\n${statementText}\n</statement_export>`,
    }],
  }];

  for (const m of models) {
    let lastError = null;
    for (let turn = 0; turn < 6; turn++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${encodeURIComponent(apiKey)}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM }] },
          contents,
          tools: [{ functionDeclarations: declarations() }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 900, thinkingConfig: { thinkingBudget: 0 } },
        }),
      });
      if (!res.ok) { lastError = `${res.status} ${(await res.text()).slice(0, 200)}`; break; }
      const data = await res.json();
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const calls = parts.filter((p) => p.functionCall);
      if (calls.length) {
        contents.push({ role: 'model', parts });
        for (const call of calls) {
          const args = call.functionCall.args || {};
          if (call.functionCall.name === 'ingest_statement' && !args.statement_csv) args.statement_csv = statementText;
          const result = callTool(call.functionCall.name, args, store);
          trace.push({ tool: call.functionCall.name, args: { ...args, statement_csv: args.statement_csv ? `[${statementText.length} chars]` : undefined }, result });
          contents.push({ role: 'user', parts: [{ functionResponse: { name: call.functionCall.name, response: { result } } }] });
        }
        continue;
      }
      const text = parts.map((p) => p.text).filter(Boolean).join('\n').trim();
      const verdict = trace.filter((t) => t.tool === 'verify_claim').map((t) => t.result).pop() || null;
      return { ok: true, model: m, answer: text, trace, verdict, turns: turn + 1 };
    }
    if (!lastError) return { ok: false, error: 'no_answer' };
    if (!/404|not found|NOT_FOUND/i.test(lastError)) return { ok: false, error: 'model_error', detail: lastError };
  }
  return { ok: false, error: 'model_error' };
}
