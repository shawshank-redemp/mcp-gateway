
import { describe, it, expect,afterAll } from "vitest";

import {
    findUserByKeyHash,
    getUpstreamToken,
    deleteUpstreamToken,
    pool
} from "../db.js";

describe("PostgreSQL integration", () => {

    it("finds a user using their API key hash", async () => {
        const userId = await findUserByKeyHash("abc123hash");

        expect(userId).toBe(1);
    });

    it("retrieves a user's upstream token", async () => {
        const token = await getUpstreamToken(1, "github-server");

        expect(token).toBe("shashank_github_token");
    });

    it("deletes a user's upstream token", async () => {
        await deleteUpstreamToken(1, "github-server");

        const token = await getUpstreamToken(1, "github-server");

        expect(token).toBeUndefined();
    });

    it("returns undefined for an unknown API key", async () => {
        const userId = await findUserByKeyHash("unknown-hash");

        expect(userId).toBeUndefined();
    });

    afterAll(async () => {
        await pool.end();
    });
});
