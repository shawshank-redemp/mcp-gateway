# MCP Gateway Reliability Proxy

A TypeScript-based HTTP gateway that sits between clients and upstream MCP-style services, adding reliability mechanisms to protect against upstream failures.

## Architecture

```text
             Client
                |
                v
       MCP Gateway (3000)
                |
       +--------+---------+
       |        |         |
   Rate      Circuit    Retry
  Limiter    Breaker   + Timeout
       |        |         |
       +--------+---------+
                |
                v
       Mock Upstream (4001)
                |
                v
          HTTP Response
                |
                v
             Client
```

## Features

### 1. Rate Limiting
- Token Bucket algorithm.
- Allows a burst of up to 5 requests.
- Refills at 1 token per second.
- Returns HTTP 429 when the bucket is empty.

### 2. Circuit Breaker
Implements three states:

- **CLOSED:** Requests are allowed.
- **OPEN:** Requests are rejected after 3 consecutive failed gateway operations.
- **HALF_OPEN:** After 10 seconds, one trial request is allowed to test upstream recovery.

Returns HTTP 503 when the circuit is open or a trial request is already in progress.

### 3. Retry Mechanism
- Maximum 2 retries after the initial attempt.
- Exponential backoff.
- Random jitter to avoid synchronized retries.
- Retries thrown errors and upstream HTTP 5xx responses.

### 4. Upstream Timeout
- Uses `AbortSignal.timeout(5000)`.
- Aborts upstream requests that exceed 5 seconds.
- Timeout failures are handled by the retry mechanism.

## Tech Stack

- TypeScript
- Node.js
- Express.js
- Vitest
- Supertest

## Project Structure

```text
mcp-gateway-reliability/
├── src/
│   ├── middleware/
│   │   ├── circuitBreaker.ts
│   │   ├── rateLimiter.ts
│   │   └── timeout.ts
│   ├── tests/
│   │   ├── app.test.ts
│   │   ├── circuitbreaker.test.ts
│   │   ├── rateLimiter.test.ts
│   │   └── retry.test.ts
│   ├── utils/
│   │   └── retry.ts
│   ├── app.ts
│   ├── index.ts
│   └── mock-upstream.ts
├── package.json
└── tsconfig.json
```

## Getting Started

### 1. Install dependencies

```bash
npm install
```

### 2. Start the mock upstream server

```bash
npx tsx src/mock-upstream.ts
```

Runs on port `4001`.

### 3. Start the gateway

In another terminal:

```bash
npm run dev
```

Runs on port `3000`.

### 4. Send a request

```bash
curl -i -X POST http://localhost:3000/mcp \
-H "Content-Type: application/json" \
-d '{"tool":"get_weather","city":"Bangalore"}'
```

## Testing

Run the test suite:

```bash
npm test
```

Check TypeScript compilation:

```bash
npx tsc --noEmit
```

Tests cover rate limiting, circuit breaker state transitions, retry behavior, and gateway integration.

## Current Limitations

- The mock upstream simulates an HTTP service; it is not a fully MCP-protocol-compliant server.
- Rate limiter and circuit breaker state are stored in memory and are not shared across gateway instances.
- The upstream URL is currently hardcoded.
- Retries of POST requests require care in production because an operation may execute more than once. Idempotency protection is important.
- Redis-backed distributed rate limiting, production observability, and multi-upstream routing are future improvements.

## Future Improvements

- Redis-backed distributed token bucket.
- Prometheus metrics and Grafana dashboards.
- Load testing with k6.
- Configurable upstream routing.
- Request correlation IDs and structured logging.
- Idempotency protection for retried operations.

---

**Project:** MCP Gateway Reliability Proxy  
**Focus:** Backend reliability, fault tolerance, and resilient HTTP request handling.
