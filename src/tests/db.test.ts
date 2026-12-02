import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";

import {
    findUserByKeyHash,
    getUpstreamToken,
    deleteUpstreamToken,
    pool
} from "../db.js";

const UPSTREAM = "github-server";
const TOKEN = `test-github-token-${randomUUID()}`;

// Rows created by this test file only. Demo data (alice, bob) is never touched.
const fixture: {
    userId?: number;
    keyHash: string;
} = {
    keyHash: `test-key-hash-${randomUUID()}`
};

describe.skipIf(!process.env.DATABASE_URL)("PostgreSQL integration", () => {

    beforeAll(async () => {
        const user = await pool.query(
            "INSERT INTO users (name) VALUES ($1) RETURNING id",
            [`test-user-${randomUUID()}`]
        );
        fixture.userId = user.rows[0].id as number;

        await pool.query(
            "INSERT INTO api_keys (user_id, key_hash) VALUES ($1, $2)",
            [fixture.userId, fixture.keyHash]
        );

        await pool.query(
            "INSERT INTO upstream_tokens (user_id, upstream, token) VALUES ($1, $2, $3)",
            [fixture.userId, UPSTREAM, TOKEN]
        );
    });

    it("finds a user using their API key hash", async () => {
        const userId = await findUserByKeyHash(fixture.keyHash);

        expect(userId).toBe(fixture.userId);
    });

    it("retrieves a user's upstream token", async () => {
        const token = await getUpstreamToken(fixture.userId!, UPSTREAM);

        expect(token).toBe(TOKEN);
    });

    it("deletes a user's upstream token", async () => {
        await deleteUpstreamToken(fixture.userId!, UPSTREAM);

        const token = await getUpstreamToken(fixture.userId!, UPSTREAM);

        expect(token).toBeUndefined();
    });

    it("returns undefined for an unknown API key", async () => {
        const userId = await findUserByKeyHash(`unknown-key-hash-${randomUUID()}`);

        expect(userId).toBeUndefined();
    });

    afterAll(async () => {
        try {
            if (fixture.userId !== undefined) {
                // Delete child rows first to respect foreign keys.
                await pool.query("DELETE FROM upstream_tokens WHERE user_id = $1", [fixture.userId]);
                await pool.query("DELETE FROM api_keys WHERE user_id = $1", [fixture.userId]);
                await pool.query("DELETE FROM users WHERE id = $1", [fixture.userId]);
            }
        } finally {
            await pool.end();
        }
    });
});
