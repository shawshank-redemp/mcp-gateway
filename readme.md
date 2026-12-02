# MCP Gateway

A small gateway that sits between MCP clients and an MCP server. It adds per-user auth, sliding-window rate limiting, safe retries with a single request deadline, a circuit breaker, and automatic recovery when an upstream server rejects a user's stored token.

Built in TypeScript (Node.js, Express), with Postgres for identity and credentials.

## Architecture

```text
MCP client
    │  POST /mcp  (JSON-RPC 2.0, Authorization: Bearer <api-key>)
    ▼
┌──────────────────────── MCP Gateway :3000 ────────────────────────┐
│ 1. API key auth        → who is calling? (key hash → user)         │
│ 2. JSON-RPC validation → reject malformed requests (-32600)        │
│ 3. Rate limiter        → 100 req/min per user, sliding window      │
│ 4. Circuit breaker     → stop calling a failing upstream           │
│ 5. Upstream token      → attach this user's token for the server   │
│ 6. Forward + retry     → 8s total deadline, retry safe methods only│
│ 7. 401 recovery        → drop stale token, return reconnect_required│
└────────────────────────────────────────────────────────────────────┘
    │                                   │
    ▼                                   ▼
MCP server :4001                   Postgres
(get_weather, create_note)         users, api_keys, upstream_tokens
```

There are two kinds of credentials:

- **Client → gateway:** an API key. Only its SHA-256 hash is stored, in `api_keys`.
- **Gateway → MCP server:** a per-user upstream token, stored in `upstream_tokens`.

The client's API key is never forwarded upstream.

## Getting started

Requirements: Node.js 20+ and Docker.

```bash
npm install
docker compose up -d          # Postgres; schema is applied on first start
npm run seed                  # creates alice and bob with API keys + upstream tokens
```

In two more terminals:

```bash
MODE=ok npx tsx src/mcp-server.ts    # MCP server on :4001 (MODE=ok | slow | error)
npm run dev                           # gateway on :3000
```

Call a tool through the gateway as Alice:

```bash
curl -s localhost:3000/mcp \
  -H "Authorization: Bearer alice-key" \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_weather","arguments":{"city":"Bangalore"}}}'
```

## Demo: revoked token recovery

1. Call `tools/list` as Alice. It works.
2. Revoke Alice's token on the MCP server:
   `curl -X POST "localhost:4001/revoke?token=tok-alice"`
3. Call again as Alice. The gateway returns `401 {"error": "reconnect_required"}` and deletes Alice's row from `upstream_tokens`.
4. Call again. It fails immediately with `reconnect_required`, and the MCP server logs show no request.
5. Call as Bob (`bob-key`). It still works. One user's bad token does not affect anyone else.

Run `npm run seed` to reset.

Other modes to try:

- `MODE=slow`: the server takes 10s to respond, so the gateway returns `504` after its 8s deadline.
- `MODE=error`: the server returns 500. `tools/list` is retried and `tools/call` is not. After 3 failures the circuit opens and the gateway returns `503`.

## Design decisions

**Sliding-window rate limiting.** Each user gets 100 requests per rolling minute, counted in six 10-second slots. Compared with a fixed one-minute window, this caps the burst at a window boundary. It uses only 6 counters per user, rather than one timestamp per request. A request is counted when it is admitted, so failed upstream calls count but rejected (429) requests don't. A client that keeps retrying therefore can't lock itself out. Responses include `Retry-After`.

**One deadline across all retries.** Per-attempt timeouts add up across retries, so a request could hang for about 15s. Instead, each request gets one 8-second budget. Every attempt and every backoff wait comes out of it, and when it runs out the gateway returns `504`.

**Never retry `tools/call`.** A tool call can have side effects (e.g. `create_note`), and MCP has no idempotency keys, so retrying could run it twice. Only `initialize`, `tools/list` and `ping` are retried (2 retries, exponential backoff with jitter), and only on 5xx, network errors or timeouts. Any unknown method gets no retries by default.

**Circuit breaker only counts server failures.** 5xx responses, network errors and timeouts count as failures. A 2xx response, including a tool result with `isError: true`, counts as success, because the server is healthy and only the tool failed. 4xx responses are neutral. In particular, an upstream `401` means one user's token is bad, not that the server is down, so it must not block other users.

**Reconnect recovery.** When the upstream rejects a user's token, the gateway deletes it and returns `reconnect_required` rather than failing on every call. Later calls fail fast without a round trip to the server. A missing token returns the same error, so clients handle one case.

**Hashed API keys.** Only SHA-256 hashes are stored, so a database leak doesn't expose usable keys. Keys are revoked with `revoked_at` rather than deleted, to keep the history. If the database is unavailable, auth returns `503`, not `401`: the user's key isn't wrong, the system is.

## Testing

```bash
npm test             # Vitest + Supertest; db.test.ts needs Postgres running
npx tsc --noEmit
```

The tests cover auth (missing, invalid and valid keys, and the database being down), per-user rate limits, safe retries, the circuit breaker staying closed on upstream 401s, token deletion on 401, and fail-fast when a token is missing.

## Limitations and next steps

- **Single instance:** rate-limit counters and circuit-breaker state live in memory. Next step: Redis with an atomic Lua script, so limits hold across instances.
- **Upstream tokens are stored in plaintext.** In production they should be encrypted at rest.
- **One upstream** (`demo-server`) with one global circuit breaker. Next: multiple upstreams with a breaker per upstream.
- **Per-tool rate limits** (e.g. stricter limits on side-effecting tools).
- **A real OAuth flow** to obtain upstream tokens, with refresh, instead of seeded tokens.
- **SSE passthrough:** the server currently replies with plain JSON (`enableJsonResponse: true`).
- **Observability:** OpenTelemetry tracing per tool call, plus an audit log table.
