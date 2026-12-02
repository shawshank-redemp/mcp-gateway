
import { describe, it, expect, beforeEach, vi } from "vitest";
import request from "supertest";
import { createHash } from "node:crypto";

// Mock database before importing the app
vi.mock("../db.js", () => ({
    findUserByKeyHash: vi.fn(async (hash: string) => {
        const goodKeyHash = createHash("sha256")
            .update("good-key")
            .digest("hex");

        const rahulKeyHash = createHash("sha256")
            .update("rahul-key")
            .digest("hex");

        if (hash === goodKeyHash) return 1;
        if (hash === rahulKeyHash) return 2;

        return undefined;
    }),
    getUpstreamToken: vi.fn(),
    deleteUpstreamToken: vi.fn()
}));

import app from "../app.js";
import {
    findUserByKeyHash,
    getUpstreamToken,
    deleteUpstreamToken
} from "../db.js";
import { resetCircuitBreaker } from "../middleware/circuitBreaker.js";
import { resetBuckets } from "../middleware/rateLimiter.js";

describe("MCP Gateway Integration", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();

    resetCircuitBreaker();
    resetBuckets();
    vi.clearAllMocks();

    vi.mocked(getUpstreamToken).mockResolvedValue("tok-alice");
    vi.mocked(deleteUpstreamToken).mockResolvedValue(undefined);
});

   it("should delete the upstream token when upstream returns 401", async () => {
    const mockFetch = vi.fn().mockResolvedValue(
        new Response("Unauthorized", { status: 401 })
    );

    vi.stubGlobal("fetch", mockFetch);

    const response = await request(app)
        .post("/mcp")
        .set("Authorization", "Bearer good-key")
        .send({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/list"
        });

    expect(response.status).toBe(401);
    expect(response.body.error).toBe("reconnect_required");

    expect(deleteUpstreamToken).toHaveBeenCalledWith(
        1,
        "demo-server"
    );

    // A 401 should not be retried
    expect(mockFetch).toHaveBeenCalledTimes(1);
});

    it("should reject an invalid API key", async () => {
        const response = await request(app)
            .post("/mcp")
            .set("Authorization", "Bearer wrong-key")
            .send({
                jsonrpc: "2.0",
                id: 1,
                method: "ping"
            });

        expect(response.status).toBe(401);
        expect(response.body.error).toBe("invalid_api_key");
    });

    it("should allow a valid API key and reach upstream", async () => {
        const mockFetch = vi.fn().mockImplementation(() =>
            Promise.resolve(
                new Response(
                    JSON.stringify({
                        jsonrpc: "2.0",
                        id: 1,
                        result: {}
                    }),
                    {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }
                )
            )
        );

        vi.stubGlobal("fetch", mockFetch);

        const response = await request(app)
            .post("/mcp")
            .set("Authorization", "Bearer good-key")
            .send({
                jsonrpc: "2.0",
                id: 1,
                method: "ping"
            });

        expect(response.status).toBe(200);
        expect(mockFetch).toHaveBeenCalledTimes(1);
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
            .set("Authorization", "Bearer good-key")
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
            .set("Authorization", "Bearer good-key")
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
        const mockFetch = vi.fn().mockImplementation(() =>
            Promise.resolve(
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
            )
        );

        vi.stubGlobal("fetch", mockFetch);

        const response = await request(app)
            .post("/mcp")
            .set("Authorization", "Bearer good-key")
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

    it("should use separate rate limits for different users", async () => {
        const mockFetch = vi.fn().mockImplementation(() =>
            Promise.resolve(
                new Response(
                    JSON.stringify({
                        jsonrpc: "2.0",
                        id: 1,
                        result: {}
                    }),
                    {
                        status: 200,
                        headers: { "Content-Type": "application/json" }
                    }
                )
            )
        );

        vi.stubGlobal("fetch", mockFetch);

        // Shashank consumes his 100 requests
        for (let i = 0; i < 100; i++) {
            const response = await request(app)
                .post("/mcp")
                .set("Authorization", "Bearer good-key")
                .send({
                    jsonrpc: "2.0",
                    id: i,
                    method: "ping"
                });

            expect(response.status).toBe(200);
        }

        // Shashank's 101st request is rejected
        const shashankResponse = await request(app)
            .post("/mcp")
            .set("Authorization", "Bearer good-key")
            .send({
                jsonrpc: "2.0",
                id: 101,
                method: "ping"
            });

        expect(shashankResponse.status).toBe(429);

        // Rahul has an independent rate limit
        const rahulResponse = await request(app)
            .post("/mcp")
            .set("Authorization", "Bearer rahul-key")
            .send({
                jsonrpc: "2.0",
                id: 102,
                method: "ping"
            });

        expect(rahulResponse.status).toBe(200);
    });

    it("should return 503 when the authentication database fails", async () => {
        vi.mocked(findUserByKeyHash).mockRejectedValueOnce(
            new Error("Database unavailable")
        );

        const response = await request(app)
            .post("/mcp")
            .set("Authorization", "Bearer good-key")
            .send({
                jsonrpc: "2.0",
                id: 1,
                method: "ping"
            });

        expect(response.status).toBe(503);
        expect(response.body.error).toBe("auth_unavailable");
    });

it("should keep circuit breaker closed after three upstream 401 responses", async () => {
    const mockFetch = vi.fn()
        .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
        .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
        .mockResolvedValueOnce(new Response("Unauthorized", { status: 401 }))
        .mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    jsonrpc: "2.0",
                    id: 4,
                    result: {}
                }),
                {
                    status: 200,
                    headers: { "Content-Type": "application/json" }
                }
            )
        );

    vi.stubGlobal("fetch", mockFetch);

    // Alice receives three 401 responses
    for (let i = 0; i < 3; i++) {
        const response = await request(app)
            .post("/mcp")
            .set("Authorization", "Bearer good-key")
            .send({
                jsonrpc: "2.0",
                id: i + 1,
                method: "tools/list"
            });

        expect(response.status).toBe(401);
    }

    // Bob should still be able to reach upstream
    const bobResponse = await request(app)
        .post("/mcp")
        .set("Authorization", "Bearer rahul-key")
        .send({
            jsonrpc: "2.0",
            id: 4,
            method: "tools/list"
        });

    expect(bobResponse.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(4);
});

it("should return 401 without calling upstream when token is missing", async () => {
    vi.mocked(getUpstreamToken).mockResolvedValueOnce(undefined);

    const mockFetch = vi.fn();
    vi.stubGlobal("fetch", mockFetch);

    const response = await request(app)
        .post("/mcp")
        .set("Authorization", "Bearer good-key")
        .send({
            jsonrpc: "2.0",
            id: 1,
            method: "tools/list"
        });

    expect(response.status).toBe(401);
    expect(response.body.error).toBe("reconnect_required");
    expect(mockFetch).not.toHaveBeenCalled();
    expect(deleteUpstreamToken).not.toHaveBeenCalled();
});

});
