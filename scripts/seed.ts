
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
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        await client.query(
            "TRUNCATE upstream_tokens, api_keys, users RESTART IDENTITY CASCADE"
        );

        for (const user of users) {
            const result = await client.query(
                "INSERT INTO users (name) VALUES ($1) RETURNING id",
                [user.name]
            );

            const userId: number = result.rows[0].id;

            await client.query(
                "INSERT INTO api_keys (user_id, key_hash) VALUES ($1, $2)",
                [userId, sha256(user.apiKey)]
            );

            await client.query(
                `INSERT INTO upstream_tokens (user_id, upstream, token)
                 VALUES ($1, 'demo-server', $2)`,
                [userId, user.upstreamToken]
            );

            console.log(`Seeded ${user.name}: API key = ${user.apiKey}`);
        }

        await client.query("COMMIT");
        console.log("Database seeding completed successfully!");
    } catch (error) {
        await client.query("ROLLBACK");
        console.error("Seeding failed:", error);
        process.exitCode = 1;
    } finally {
        client.release();
        await pool.end();
    }
}

await seed();
