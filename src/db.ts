import pg from "pg"; //pg is a Node.js PostgreSQL client library.
//allow your TypeScript application to communicate with your PostgreSQL database.

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://gateway:gateway@localhost:5432/gateway",
});
export async function findUserByKeyHash(hash: string) {
    const r = await pool.query(
        "SELECT user_id FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL",
        [hash]
    );

    return r.rows[0]?.user_id as number | undefined;
}
export async function getUpstreamToken(userId: number, upstream: string) {
    const r = await pool.query(
        "SELECT token FROM upstream_tokens WHERE user_id = $1 AND upstream = $2",
        [userId, upstream]
    );

    return r.rows[0]?.token as string | undefined;
}
export async function deleteUpstreamToken(userId: number, upstream: string) {
    await pool.query(
        "DELETE FROM upstream_tokens WHERE user_id = $1 AND upstream = $2",
        [userId, upstream]
    );
}