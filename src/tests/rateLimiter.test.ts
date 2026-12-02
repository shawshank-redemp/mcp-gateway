
import {
    describe,
    it,
    expect,
    beforeEach,
    afterEach,
    vi
} from "vitest";

import request from "supertest";
import { createHash } from "node:crypto";

// Mock PostgreSQL authentication and upstream tokens
vi.mock("../db.js", () => ({
    findUserByKeyHash: vi.fn(async (hash: string) => {
        const shashankHash = createHash("sha256")
            .update("good-key")
            .digest("hex");

        const rahulHash = createHash("sha256")
            .update("rahul-key")
            .digest("hex");

        if (hash === shashankHash) return 1;
        if (hash === rahulHash) return 2;

        return undefined;
    }),

    getUpstreamToken: vi.fn(),
    deleteUpstreamToken: vi.fn()
}));

import app from "../app.js";
import { getUpstreamToken } from "../db.js";
import { resetBuckets } from "../middleware/rateLimiter.js";
import { resetCircuitBreaker } from "../middleware/circuitBreaker.js";

describe("Sliding Window Rate Limiter", () => {

    beforeEach(() => {
        vi.unstubAllGlobals();

        resetBuckets();
        resetCircuitBreaker();

        // Give every authenticated user a valid upstream token
        vi.mocked(getUpstreamToken).mockResolvedValue("tok-alice");

        // Return a fresh successful response for every upstream request
        vi.stubGlobal(
            "fetch",
            vi.fn().mockImplementation(() =>
                Promise.resolve(
                    new Response(
                        JSON.stringify({
                            jsonrpc: "2.0",
                            id: 1,
                            result: {}
                        }),
                        {
                            status: 200,
                            headers: {
                                "Content-Type": "application/json"
                            }
                        }
                    )
                )
            )
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    async function sendPing(apiKey: string) {
        return request(app)
            .post("/mcp")
            .set("Authorization", `Bearer ${apiKey}`)
            .send({
                jsonrpc: "2.0",
                id: 1,
                method: "ping"
            });
    }

    it("allows 100 requests and rejects the 101st with Retry-After", async () => {

        for (let i = 0; i < 100; i++) {
            const response = await sendPing("good-key");
            expect(response.status).toBe(200);
        }

        const blocked = await sendPing("good-key");

        expect(blocked.status).toBe(429);
        expect(blocked.headers["retry-after"]).toBeDefined();
    });

    it("allows requests again after 60 seconds", async () => {

        let now = Date.now();
        vi.spyOn(Date, "now").mockImplementation(() => now);

        for (let i = 0; i < 100; i++) {
            await sendPing("good-key");
        }

        expect((await sendPing("good-key")).status).toBe(429);

        now += 60_000;

        expect((await sendPing("good-key")).status).toBe(200);
    });

    it("does not count rejected (429) requests", async () => {

        let now = Date.now();
        vi.spyOn(Date, "now").mockImplementation(() => now);

        for (let i = 0; i < 100; i++) {
            await sendPing("good-key");
        }

        // These requests should all be rejected
        for (let i = 0; i < 50; i++) {
            expect((await sendPing("good-key")).status).toBe(429);
        }

        now += 60_000;

        expect((await sendPing("good-key")).status).toBe(200);
    });

    it("keeps separate windows per user", async () => {

        for (let i = 0; i < 100; i++) {
            await sendPing("good-key");
        }

        // Shashank's 101st request is rejected
        expect((await sendPing("good-key")).status).toBe(429);

        // Rahul still has his own rate limit
        expect((await sendPing("rahul-key")).status).toBe(200);
    });

    it("allows requests when older slots leave the rolling window", async () => {

        let now = Date.now();
        vi.spyOn(Date, "now").mockImplementation(() => now);

        // 60 requests at t = 0
        for (let i = 0; i < 60; i++) {
            await sendPing("good-key");
        }

        // Move forward 30 seconds
        now += 30_000;

        // 40 more requests at t = 30 seconds
        for (let i = 0; i < 40; i++) {
            await sendPing("good-key");
        }

        // Total = 100, so next request is rejected
        expect((await sendPing("good-key")).status).toBe(429);

        // Move to t = 61 seconds
        now += 31_000;

        // First 60 requests have expired
        expect((await sendPing("good-key")).status).toBe(200);
    });

});
