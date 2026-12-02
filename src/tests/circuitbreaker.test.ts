
import { describe, it, expect, beforeEach, vi } from "vitest";

import {
    circuitBreaker,
    recordFailure,
    resetCircuitBreaker,
    recordSuccess,
    recordNeutral
} from "../middleware/circuitBreaker.js";

describe("Circuit Breaker", () => {

    beforeEach(() => {
        resetCircuitBreaker();
        vi.useRealTimers();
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
    });

    it("should close the circuit after a successful trial request", () => {
        vi.useFakeTimers();

        recordFailure();
        recordFailure();
        recordFailure();

        vi.advanceTimersByTime(10001);

        const req = {} as any;

        const res = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn()
        } as any;

        const next = vi.fn();

        // First request moves circuit to HALF_OPEN
        circuitBreaker(req, res, next);

        expect(next).toHaveBeenCalled();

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
    });

    it("should release HALF_OPEN probe after a neutral response", () => {
        vi.useFakeTimers();

        recordFailure();
        recordFailure();
        recordFailure();

        vi.advanceTimersByTime(10001);

        const req = {} as any;

        const createResponse = () => ({
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis()
        }) as any;

        // First request enters HALF_OPEN
        const res1 = createResponse();
        const next1 = vi.fn();

        circuitBreaker(req, res1, next1);

        expect(next1).toHaveBeenCalled();

        // Simulate a neutral response, such as upstream 401
        recordNeutral();

        // Another request should now be allowed
        const res2 = createResponse();
        const next2 = vi.fn();

        circuitBreaker(req, res2, next2);

        expect(next2).toHaveBeenCalled();
        expect(res2.status).not.toHaveBeenCalled();
    });

});
