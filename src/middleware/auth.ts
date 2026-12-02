
import { createHash } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { findUserByKeyHash } from "../db.js";

export async function apiKeyAuth(
    req: Request,
    res: Response,
    next: NextFunction
) {
    const header = req.headers.authorization ?? "";

    if (!header.startsWith("Bearer ")) {
        return res.status(401).json({ error: "missing_api_key" });
    }

    const key = header.slice("Bearer ".length).trim();

    if (!key) {
        return res.status(401).json({ error: "missing_api_key" });
    }

    const hash = createHash("sha256").update(key).digest("hex");

    try {
        const userId = await findUserByKeyHash(hash);

        if (!userId) {
            return res.status(401).json({ error: "invalid_api_key" });
        }

        res.locals.userId = userId;
        next();
    } catch (err) {
        console.error("auth db error", err);
        return res.status(503).json({ error: "auth_unavailable" });
    }
}
