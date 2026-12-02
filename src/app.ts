
import express from "express";

import {
    circuitBreaker,
    recordSuccess,
    recordFailure
} from "./middleware/circuitBreaker.js";

import { rateLimiter } from "./middleware/rateLimiter.js";
import { retry, DeadlineExceeded } from "./utils/retry.js";

const app = express();

app.use(express.json());

const UPSTREAM_URL =
    process.env.UPSTREAM_URL ?? "http://localhost:4001/mcp";

const SAFE_METHODS = new Set([
    "initialize",
    "tools/list",
    "ping"
]);

// Health check
app.get("/health", rateLimiter, (req, res) => {
    res.json({ status: "ok" });
});

// MCP Gateway endpoint
app.post("/mcp", rateLimiter, circuitBreaker, async (req, res) => {

    console.log("Gateway received:", req.body);

    const body = req.body;

    // 1. Validate JSON-RPC request
    if (
        !body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        body.jsonrpc !== "2.0" ||
        typeof body.method !== "string"
    ) {
        return res.status(400).json({
            jsonrpc: "2.0",
            id: null,
            error: {
                code: -32600,
                message: "Invalid Request"
            }
        });
    }

    // 2. Decide retry count based on MCP method
    const method = body.method;
    const maxRetries = SAFE_METHODS.has(method) ? 2 : 0;

    console.log("MCP method:", method);
    console.log("Maximum retries:", maxRetries);

    // 3. One deadline for the entire request
    const deadline = Date.now() + 8000;

    try {
        const upstreamResponse = await retry(
            async (signal) => {

                const upstream = await fetch(UPSTREAM_URL, {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                        "Accept": "application/json, text/event-stream"
                    },
                    body: JSON.stringify(body),
                    signal
                });

                // Retry only HTTP 5xx
                if (upstream.status >= 500) {
                    throw new Error("Upstream server error");
                }

                // Read response inside retry to include body reading
                // within the request deadline
                const responseBody = await upstream.text();

                return {
                    status: upstream.status,
                    contentType:
                        upstream.headers.get("content-type") ??
                        "application/json",
                    body: responseBody
                };
            },
            {
                maxRetries,
                initialDelay: 200,
                deadline
            }
        );

        // 4. Circuit breaker: 200 means upstream is healthy
        if (upstreamResponse.status === 200) {
            recordSuccess();
        }

        // 5. 4xx responses are neutral:
        // neither recordSuccess nor recordFailure

        // 6. Pass the upstream response through
        return res
            .status(upstreamResponse.status)
            .set("Content-Type", upstreamResponse.contentType)
            .send(upstreamResponse.body);

    } catch (error) {

        // Only errors that reach here are upstream 5xx,
        // network errors, or deadline/timeout errors.
        recordFailure();

        console.error("Upstream request failed:", error);

        if (error instanceof DeadlineExceeded) {
            return res.status(504).json({
                error: "gateway_timeout"
            });
        }

        return res.status(502).json({
            error: "Upstream server failed after retries"
        });
    }
});

export default app;
