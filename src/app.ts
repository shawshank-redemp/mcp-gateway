
import express from "express";
import { apiKeyAuth } from "./middleware/auth.js";
import {
    getUpstreamToken,
    deleteUpstreamToken
} from "./db.js";

import {
    circuitBreaker,
    recordSuccess,
    recordFailure,
    recordNeutral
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

// Health check (kept public)
app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

// MCP Gateway endpoint
app.post(
    "/mcp",
    apiKeyAuth,
    rateLimiter,
    circuitBreaker,
    async (req, res) => {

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
            recordNeutral();

            return res.status(400).json({
                jsonrpc: "2.0",
                id: null,
                error: {
                    code: -32600,
                    message: "Invalid Request"
                }
            });
        }

        const userId = res.locals.userId as number;

        // 2. Retrieve the user's upstream token
        let upstreamToken: string | undefined;

        try {
            upstreamToken = await getUpstreamToken(
                userId,
                "demo-server"
            );
        } catch (error) {
            console.error(
                "Failed to retrieve upstream token:",
                error
            );

            recordNeutral();

            return res.status(503).json({
                error: "upstream_auth_unavailable"
            });
        }

        // 3. Handle missing upstream token
        if (!upstreamToken) {
            recordNeutral();

            return res.status(401).json({
                error: "reconnect_required",
                upstream: "demo-server",
                message: "No active connection to demo-server. Please reconnect."
            });
        }

        // 4. Decide retry count based on MCP method
        const method = body.method;
        const maxRetries = SAFE_METHODS.has(method) ? 2 : 0;

        console.log("MCP method:", method);
        console.log("Maximum retries:", maxRetries);

        // 5. One deadline for the entire request
        const deadline = Date.now() + 8000;

        try {
            const upstreamResponse = await retry(
                async (signal) => {

                    const upstream = await fetch(UPSTREAM_URL, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json",
                            "Accept": "application/json, text/event-stream",
                            "Authorization": `Bearer ${upstreamToken}`
                        },
                        body: JSON.stringify(body),
                        signal
                    });

                    // Retry only HTTP 5xx
                    if (upstream.status >= 500) {
                        throw new Error("Upstream server error");
                    }

                    // Read response inside retry to include body
                    // reading within the request deadline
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

            // 6. Handle revoked or expired upstream credentials
            if (upstreamResponse.status === 401) {

                try {
                    await deleteUpstreamToken(
                        userId,
                        "demo-server"
                    );
                } catch (error) {
                    console.error(
                        "Failed to delete stale upstream token:",
                        error
                    );
                }

                recordNeutral();

                return res.status(401).json({
                    error: "reconnect_required",
                    upstream: "demo-server",
                    message: "Your access to demo-server expired or was revoked. Please reconnect."
                });
            }

            // 7. Circuit breaker: 2xx means upstream is healthy
            if (
                upstreamResponse.status >= 200 &&
                upstreamResponse.status < 300
            ) {
                recordSuccess();
            } else {
                recordNeutral();
            }

            // 8. Other 4xx responses are neutral

            // 9. Pass upstream response through
            return res
                .status(upstreamResponse.status)
                .set("Content-Type", upstreamResponse.contentType)
                .send(upstreamResponse.body);

        } catch (error) {

            // Upstream 5xx, network errors or timeout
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
    }
);

export default app;
