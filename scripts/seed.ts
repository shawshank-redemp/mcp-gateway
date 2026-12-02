
import { createHash } from "node:crypto";
import { pool } from "../src/db.js";

const sha256 = (value: string): string =>
    createHash("sha256").update(value).digest("hex");

const users = [
    {
        name: "alice",
        apiKey: "alice-key",
        upstreamToken: "tok-alice"
    },
    {
        name: "bob",
        apiKey: "bob-key",
        upstreamToken: "tok-bob"
    }
];

async function seed() {
    try {
        await pool.query("BEGIN");

        // Reset local demo data
        await pool.query(
            "TRUNCATE upstream_tokens, api_keys, users RESTART IDENTITY CASCADE"
        );

        for (const user of users) {
            const result = await pool.query(
                "INSERT INTO users (name) VALUES ($1) RETURNING id",
                [user.name]
            );

            const userId: number = result.rows[0].id;

            // Store only the SHA-256 hash of the API key
            await pool.query(
                "INSERT INTO api_keys (user_id, key_hash) VALUES ($1, $2)",
                [userId, sha256(user.apiKey)]
            );

            // Store the upstream token
            await pool.query(
                `INSERT INTO upstream_tokens (user_id, upstream, token)
                 VALUES ($1, 'demo-server', $2)`,
                [userId, user.upstreamToken]
            );

            console.log(`Seeded ${user.name}: API key = ${user.apiKey}`);
        }

        await pool.query("COMMIT");
        console.log("Database seeding completed successfully!");
    } catch (error) {
        await pool.query("ROLLBACK");
        console.error("Seeding failed:", error);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

await seed();
