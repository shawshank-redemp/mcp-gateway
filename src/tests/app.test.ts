
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";

import app from "../app.js";
import { resetCircuitBreaker } from "../middleware/circuitBreaker.js";
import { resetBuckets } from "../middleware/rateLimiter.js";

describe("MCP Gateway Integration", () => {
    beforeEach(() => {
        resetCircuitBreaker();
        resetBuckets();
        vi.restoreAllMocks();
    });

    it("should forward the request to upstream and return its response", async () => {
        const mockFetch = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    success: true,
                    message: "Upstream response"
                }),
                {
                    status: 200,
                    headers: {
                        "Content-Type": "application/json"
                    }
                }
            )
        );

        vi.stubGlobal("fetch", mockFetch);

        const response = await request(app)
            .post("/mcp")
            .set("x-client-id", "integration-test")
            .send({
                tool: "get_weather",
                city: "Bangalore"
            });

        expect(response.status).toBe(200);
        expect(response.body.success).toBe(true);
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });
});
