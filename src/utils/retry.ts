
export class DeadlineExceeded extends Error {
    constructor() {
        super("Request deadline exceeded");
        this.name = "DeadlineExceeded";
    }
}

interface RetryOptions {
    maxRetries: number;
    initialDelay: number;
    deadline: number;
}

export async function retry<T>(
    op: (signal: AbortSignal) => Promise<T>,
    opts: RetryOptions
): Promise<T> {

    for (let attempt = 0; ; attempt++) {

        // 1. Calculate how much time is left
        const remaining = opts.deadline - Date.now();

        // 2. Stop if the request deadline has expired
        if (remaining <= 0) {
            throw new DeadlineExceeded();
        }

        try {
            // 3. Give this attempt only the remaining time
            return await op(AbortSignal.timeout(remaining));

        } catch (err) {

            // 4a. If the deadline passed during this attempt (e.g. the
            //     per-attempt signal aborted at the deadline), report that
            //     as a deadline expiry rather than an upstream failure
            if (Date.now() >= opts.deadline) {
                throw new DeadlineExceeded();
            }

            // 4. If no retries are left, propagate the upstream error
            if (attempt >= opts.maxRetries) {
                throw err;
            }

            // 5. Calculate exponential backoff
            const delay =
                opts.initialDelay * 2 ** attempt +
                Math.random() * 100;

            // 6. Don't sleep if the next retry cannot fit
            if (Date.now() + delay >= opts.deadline) {
                throw new DeadlineExceeded();
            }

            // 7. Wait before retrying
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}