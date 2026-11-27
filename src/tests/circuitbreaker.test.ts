import { describe, it, expect, beforeEach, vi } from "vitest";
import {
    circuitBreaker,
    recordFailure,
    resetCircuitBreaker,
    recordSuccess,
} from "../middleware/circuitBreaker.js";

describe("Circuit Breaker", () => {
    beforeEach(() => {
        resetCircuitBreaker();
    });

    it("should reject requests after 3 failures", () => {
        recordFailure();
        recordFailure();
        recordFailure();

        const req = {} as any;

        const res = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis()
        } as any;

        const next = vi.fn();

        circuitBreaker(req, res, next);

        expect(res.status).toHaveBeenCalledWith(503);
        expect(next).not.toHaveBeenCalled();
    });
    it("should transition from OPEN to HALF_OPEN after 10 seconds", () => {
    vi.useFakeTimers();

    recordFailure();
    recordFailure();
    recordFailure();

    vi.advanceTimersByTime(10001);

    const req = {} as any;
    const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn().mockReturnThis()
    } as any;
    const next = vi.fn();

    circuitBreaker(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();

    vi.useRealTimers();
});
it("should close the circuit after a successful trial request", () => {
    vi.useFakeTimers();

    recordFailure();
    recordFailure();
    recordFailure();

    vi.advanceTimersByTime(10001);

    // First request moves circuit to HALF_OPEN
    const req = {} as any;
    const res = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn()
    } as any;
    const next = vi.fn();

    circuitBreaker(req, res, next);

    // Simulate successful upstream response
    recordSuccess();

    // Another request should now pass
    const nextAfterSuccess = vi.fn();
    const resAfterSuccess = {
        status: vi.fn().mockReturnThis(),
        json: vi.fn()
    } as any;

    circuitBreaker(req, resAfterSuccess, nextAfterSuccess);

    expect(nextAfterSuccess).toHaveBeenCalled();
    expect(resAfterSuccess.status).not.toHaveBeenCalled();

    vi.useRealTimers();
});
});