
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { retry } from "../utils/retry.js";

describe("retry", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(Math, "random").mockReturnValue(0);
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it("should return immediately when operation succeeds", async () => {
        const operation = vi.fn().mockResolvedValue("success");

        const result = await retry(operation, {
            maxRetries: 2,
            initialDelay: 100,
            deadline: Date.now() + 10000
        });

        expect(result).toBe("success");
        expect(operation).toHaveBeenCalledTimes(1);
    });

    it("should retry when operation fails and eventually succeeds", async () => {
        let attempts = 0;

        const operation = vi.fn(async () => {
            attempts++;

            if (attempts === 1) {
                throw new Error("Temporary failure");
            }

            return "success";
        });

        const promise = retry(operation, {
            maxRetries: 2,
            initialDelay: 100,
            deadline: Date.now() + 10000
        });

        await vi.runAllTimersAsync();

        await expect(promise).resolves.toBe("success");
        expect(operation).toHaveBeenCalledTimes(2);
    });

    it("should throw an error after all retries are exhausted", async () => {
        const operation = vi.fn().mockRejectedValue(
            new Error("Upstream failed")
        );

        const promise = retry(operation, {
            maxRetries: 2,
            initialDelay: 100,
            deadline: Date.now() + 10000
        });

        const assertion = expect(promise).rejects.toThrow("Upstream failed");

        await vi.runAllTimersAsync();

        await assertion;
        expect(operation).toHaveBeenCalledTimes(3);
    });
});
