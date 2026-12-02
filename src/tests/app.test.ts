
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

    it("should retry tools/list twice and succeed on the third attempt", async () => {
        const mockFetch = vi.fn()
            .mockResolvedValueOnce(new Response("Server error", { status: 500 }))
            .mockResolvedValueOnce(new Response("Server error", { status: 500 }))
            .mockResolvedValueOnce(
                new Response(
                    JSON.stringify({
                        jsonrpc: "2.0",
                        id: 1,
                        result: { tools: [] }
                    }),
                    {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }
                )
            );

        vi.stubGlobal("fetch", mockFetch);

        const response = await request(app)
            .post("/mcp")
            .set("x-client-id", "test-list")
            .send({
                jsonrpc: "2.0",
                id: 1,
                method: "tools/list"
            });

        expect(response.status).toBe(200);
        expect(mockFetch).toHaveBeenCalledTimes(3);
    });

    it("should never retry tools/call after HTTP 500", async () => {
        const mockFetch = vi.fn().mockResolvedValue(
            new Response("Server error", { status: 500 })
        );

        vi.stubGlobal("fetch", mockFetch);

        const response = await request(app)
            .post("/mcp")
            .set("x-client-id", "test-call")
            .send({
                jsonrpc: "2.0",
                id: 2,
                method: "tools/call",
                params: {
                    name: "create_note",
                    arguments: { text: "Study Java" }
                }
            });

        expect(response.status).toBe(502);
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("should pass through HTTP 200 with isError true without retrying", async () => {
        const mockFetch = vi.fn().mockResolvedValue(
            new Response(
                JSON.stringify({
                    jsonrpc: "2.0",
                    id: 3,
                    result: {
                        isError: true,
                        content: [
                            { type: "text", text: "Tool execution failed" }
                        ]
                    }
                }),
                {
                    status: 200,
                    headers: { "Content-Type": "application/json" }
                }
            )
        );

        vi.stubGlobal("fetch", mockFetch);

        const response = await request(app)
            .post("/mcp")
            .set("x-client-id", "test-tool-error")
            .send({
                jsonrpc: "2.0",
                id: 3,
                method: "tools/call",
                params: {
                    name: "create_note",
                    arguments: { text: "Study Java" }
                }
            });

        expect(response.status).toBe(200);
        expect(response.body.result.isError).toBe(true);
        expect(mockFetch).toHaveBeenCalledTimes(1);
    });
});
