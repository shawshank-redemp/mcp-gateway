
import type { Request, Response, NextFunction } from "express";

type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

let state: CircuitState = "CLOSED";
let failureCount = 0;

const FAILURE_THRESHOLD = 3;
const RESET_TIMEOUT = 10000;

let openedAt = 0;
let halfOpenRequest = false;

export function circuitBreaker(
    req: Request,
    res: Response,
    next: NextFunction
) {
    if (state === "OPEN") {
        const elapsed = Date.now() - openedAt;

        if (elapsed >= RESET_TIMEOUT) {
            state = "HALF_OPEN";
        } else {
            return res.status(503).json({
                error: "Service temporarily unavailable"
            });
        }
    }

    if (state === "HALF_OPEN") {
        if (halfOpenRequest) {
            return res.status(503).json({
                error: "Service temporarily unavailable"
            });
        }

        halfOpenRequest = true;
    }

    next();
}

export function recordFailure() {
    failureCount++;

    if (
        failureCount >= FAILURE_THRESHOLD ||
        state === "HALF_OPEN"
    ) {
        state = "OPEN";
        openedAt = Date.now();
        halfOpenRequest = false;
    }
}

export function recordSuccess() {
    failureCount = 0;
    state = "CLOSED";
    halfOpenRequest = false;
}

// A neutral response does not indicate upstream failure or success.
// Release the half-open probe so another request can try.
export function recordNeutral() {
    if (state === "HALF_OPEN") {
        halfOpenRequest = false;
    }
}

export function resetCircuitBreaker() {
    state = "CLOSED";
    failureCount = 0;
    openedAt = 0;
    halfOpenRequest = false;
}
