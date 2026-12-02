import type { Request, Response, NextFunction } from "express";

const SLOT_MS = 10_000;          // each slot covers 10 seconds
const SLOTS = 6;                 // 6 slots = 60-second window
const LIMIT = 100;               // max requests per window

// clientId -> (slotIndex -> count)
const windows = new Map<string, Map<number, number>>();

export function rateLimiter(req: Request, res: Response, next: NextFunction) {
    const clientId = (req.headers["x-client-id"] as string) || req.ip || "unknown";
    const now = Date.now();
    const currentSlot = Math.floor(now / SLOT_MS);

    const window = windows.get(clientId) ?? new Map<number, number>();

    // 1. Drop slots that are outside the 60-second window
    for (const slot of window.keys()) {
        if (slot <= currentSlot - SLOTS) window.delete(slot);
    }

    // 2. Count requests in the window
    let total = 0;
    for (const count of window.values()) total += count;

    // 3. Over the limit -> reject, and do NOT count this request
    if (total >= LIMIT) {
        const oldestSlot = Math.min(...window.keys());
        const freesAt = (oldestSlot + SLOTS) * SLOT_MS;           // when oldest slot leaves
        const retryAfterSec = Math.max(1, Math.ceil((freesAt - now) / 1000));
        res.set("Retry-After", String(retryAfterSec));
        return res.status(429).json({ error: "rate_limited", retry_after_seconds: retryAfterSec });
    }

    // 4. Allowed -> count it in the current slot
    window.set(currentSlot, (window.get(currentSlot) ?? 0) + 1);
    windows.set(clientId, window);
    next();
}

export function resetBuckets() {   // keep the name so existing imports still work
    windows.clear();
}