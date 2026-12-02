
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";

import app from "../app.js";
import { resetBuckets } from "../middleware/rateLimiter.js";
import { resetCircuitBreaker } from "../middleware/circuitBreaker.js";

describe("Sliding Window Rate Limiter", () => {

    beforeEach(() => {
        resetBuckets();
        resetCircuitBreaker();
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("allows 100 requests and rejects the 101st with Retry-After", async () => {

        for (let i = 0; i < 100; i++) {
            const r = await request(app)
                .get("/health")
                .set("x-client-id", "A");

            expect(r.status).toBe(200);
        }

        const blocked = await request(app)
            .get("/health")
            .set("x-client-id", "A");

        expect(blocked.status).toBe(429);
        expect(blocked.headers["retry-after"]).toBeDefined();
    });

    it("allows requests again after 60 seconds", async () => {

        let now = Date.now();
        vi.spyOn(Date, "now").mockImplementation(() => now);

        for (let i = 0; i < 100; i++) {
            await request(app)
                .get("/health")
                .set("x-client-id", "A");
        }

        expect(
            (await request(app).get("/health").set("x-client-id", "A")).status
        ).toBe(429);

        now += 60_000;

        expect(
            (await request(app).get("/health").set("x-client-id", "A")).status
        ).toBe(200);
    });

    it("does not count rejected (429) requests", async () => {

        let now = Date.now();
        vi.spyOn(Date, "now").mockImplementation(() => now);

        for (let i = 0; i < 100; i++) {
            await request(app)
                .get("/health")
                .set("x-client-id", "A");
        }

        // These requests should all be rejected.
        for (let i = 0; i < 50; i++) {
            await request(app)
                .get("/health")
                .set("x-client-id", "A");
        }

        now += 60_000;

        expect(
            (await request(app).get("/health").set("x-client-id", "A")).status
        ).toBe(200);
    });

    it("keeps separate windows per client", async () => {

        for (let i = 0; i < 100; i++) {
            await request(app)
                .get("/health")
                .set("x-client-id", "A");
        }

        expect(
            (await request(app).get("/health").set("x-client-id", "A")).status
        ).toBe(429);

        expect(
            (await request(app).get("/health").set("x-client-id", "B")).status
        ).toBe(200);
    });

    it("allows requests when older slots leave the rolling window", async () => {

        let now = Date.now();
        vi.spyOn(Date, "now").mockImplementation(() => now);

        // 60 requests at t = 0
        for (let i = 0; i < 60; i++) {
            await request(app)
                .get("/health")
                .set("x-client-id", "A");
        }

        // Move forward 30 seconds
        now += 30_000;

        // 40 more requests at t = 30 seconds
        for (let i = 0; i < 40; i++) {
            await request(app)
                .get("/health")
                .set("x-client-id", "A");
        }

        // Total = 100, so the next request is rejected.
        expect(
            (await request(app).get("/health").set("x-client-id", "A")).status
        ).toBe(429);

        // Move to t = 61 seconds. The first 60 requests have expired.
        now += 31_000;

        expect(
            (await request(app).get("/health").set("x-client-id", "A")).status
        ).toBe(200);
    });

});
