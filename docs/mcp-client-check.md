# MCP client check

Run with the official MCP TypeScript SDK, stdio transport, against `mcp/server.mjs`:

```
npm i @modelcontextprotocol/sdk
node scripts/mcp-check.mjs
```

Output, 12 December 2026:

```
connected: {"name":"ledgerline","version":"1.0.0"}
tools: ingest_statement, verify_claim, find_payment, ledger_stats
ingest: 89 rows, covers 2026-11-01 -> 2026-11-30
verdict: refund_owed | evidence rows: 1
Verdict: refund_owed (Money is with the business, refund owed), confidence high.
Evidence: 2026-11-14 credit ₹1,499 "UPI-sneha.17@ybl-402318765401-KETTLE AND CO-ORDER 8841-PAYMENT FROM PHONEPE" ref 402318765401.
Next: The payment is in the ledger, so the business holds the money. Refund it and quote the original reference. A person approves any refund before it is sent.

second verdict: no_payment_in_ledger | requiresHuman: false
```

What this establishes: the handshake, `tools/list`, `tools/call` with structured content, and the error-free path for both a positive and a negative verdict. It does not test a desktop client's UI, only the protocol.
