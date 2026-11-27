import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import request from "supertest";
import { resetCircuitBreaker } from "../middleware/circuitBreaker.js";
import app from "../app.js";
import { resetBuckets } from "../middleware/rateLimiter.js";
describe("Token Bucket Rate Limiter", () => {

    beforeEach(() => {
        resetBuckets();
        resetCircuitBreaker();
    });

    it("should allow the first 5 requests and reject the 6th", async () => {

    for (let i = 0; i < 5; i++) {
    const response = await request(app).get("/health");
    expect(response.status).toBe(200);
    }
    const response = await request(app).get("/health");
    expect(response.status).toBe(429);

    });
    it("should refill tokens after 3 seconds", async () => {
    // Empty the bucket
    for (let i = 0; i < 5; i++) {
        await request(app).get("/health");
    }

    // Confirm bucket is empty
    const blocked = await request(app).get("/health");
    expect(blocked.status).toBe(429);

    // Wait 3 seconds using a controlled clock
    let currentTime = Date.now();
    const dateNowSpy = vi.spyOn(Date, "now")
        .mockImplementation(() => currentTime);

    currentTime += 3000;

    // Three requests should succeed
    for (let i = 0; i < 3; i++) {
        const response = await request(app).get("/health");
        expect(response.status).toBe(200);
    }

    // Fourth request should be rejected
    const fourth = await request(app).get("/health");
    expect(fourth.status).toBe(429);

    dateNowSpy.mockRestore();
});
it("should maintain separate buckets for different clients", async () => {
    // Client A consumes all 5 tokens
    for (let i = 0; i < 5; i++) {
        await request(app)
            .get("/health")
            .set("x-client-id", "client-A");
    }

    // Client A should be blocked
    const responseA = await request(app)
        .get("/health")
        .set("x-client-id", "client-A");

    expect(responseA.status).toBe(429);

    // Client B should still be allowed
    const responseB = await request(app)
        .get("/health")
        .set("x-client-id", "client-B");

    expect(responseB.status).toBe(200);
});

});