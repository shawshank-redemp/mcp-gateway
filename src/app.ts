
import express from "express";

import {
    circuitBreaker,
    recordSuccess,
    recordFailure
} from "./middleware/circuitBreaker.js";

import { rateLimiter } from "./middleware/rateLimiter.js";
import { timeoutMiddleware } from "./middleware/timeout.js";
import { retry } from "./utils/retry.js";

const app = express();

app.use(express.json());

// Health check
app.get("/health", timeoutMiddleware, rateLimiter, (req, res) => {
    res.json({
        status: "ok"
    });
});

// MCP Gateway endpoint
app.post("/mcp", rateLimiter, circuitBreaker, async (req, res) => {

    console.log("Gateway received:", req.body);

    try {
        const response = await retry(
            async () => {
                const upstreamResponse = await fetch(
                    "http://localhost:4001/mcp",
                    {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify(req.body),
                        signal: AbortSignal.timeout(5000)
                    }
                );

                if (upstreamResponse.status >= 500) {
                    throw new Error("Upstream server error");
                }

                return upstreamResponse;
            },
            {
                maxRetries: 2,
                initialDelay: 200
            }
        );

        const data = await response.json();

        recordSuccess();

        res.status(response.status).json(data);

    } catch (error) {

        recordFailure();

        console.error("Upstream request failed:", error);

        res.status(502).json({
            error: "Upstream server failed after retries"
        });
    }
});

export default app;
