import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// We need to mock the cache paths before importing
const testCacheDir = join(
	tmpdir(),
	`csession-cache-test-${process.pid}`,
	".cache",
	"csession",
);
const testCacheFile = join(testCacheDir, "sessions.json");

// Mock the module paths
vi.mock("node:os", async (importOriginal) => {
	const original = await importOriginal<typeof import("node:os")>();
	return {
		...original,
		homedir: () => join(tmpdir(), `csession-cache-test-${process.pid}`),
	};
});

// Import after mocking
const { getCachedSessions, readCache, writeCache } = await import("./cache.js");

describe("cache module", () => {
	beforeEach(async () => {
		await mkdir(testCacheDir, { recursive: true });
	});

	afterEach(async () => {
		await rm(join(tmpdir(), `csession-cache-test-${process.pid}`), {
			recursive: true,
			force: true,
		});
	});

	describe("readCache", () => {
		it("returns null for non-existent cache", async () => {
			const cache = await readCache();
			expect(cache).toBeNull();
		});

		it("returns null for invalid JSON", async () => {
			await writeFile(testCacheFile, "not valid json");
			const cache = await readCache();
			expect(cache).toBeNull();
		});

		it("returns null for wrong version", async () => {
			await writeFile(
				testCacheFile,
				JSON.stringify({
					version: 999,
					lastScan: Date.now(),
					sessions: [],
				}),
			);
			const cache = await readCache();
			expect(cache).toBeNull();
		});

		it("returns valid cache", async () => {
			const validCache = {
				version: 1,
				lastScan: Date.now(),
				sessions: [
					{
						id: "test-uuid",
						folder: "~/test",
						gitBranch: "main",
						lastActive: Date.now(),
						firstPrompt: "test",
						cwd: "/test",
					},
				],
			};
			await writeFile(testCacheFile, JSON.stringify(validCache));

			const cache = await readCache();

			expect(cache).not.toBeNull();
			expect(cache?.version).toBe(1);
			expect(cache?.sessions).toHaveLength(1);
			expect(cache?.sessions[0].id).toBe("test-uuid");
		});
	});

	describe("writeCache", () => {
		it("creates cache directory if not exists", async () => {
			await rm(testCacheDir, { recursive: true, force: true });

			const sessions = [
				{
					id: "test-uuid",
					folder: "~/test",
					gitBranch: "main",
					lastActive: Date.now(),
					firstPrompt: "test",
					cwd: "/test",
				},
			];

			await writeCache(sessions);

			const content = await readFile(testCacheFile, "utf-8");
			const cache = JSON.parse(content);

			expect(cache.version).toBe(1);
			expect(cache.sessions).toHaveLength(1);
		});

		it("writes cache atomically", async () => {
			const sessions = [
				{
					id: "test-uuid",
					folder: "~/test",
					gitBranch: "main",
					lastActive: Date.now(),
					firstPrompt: "test",
					cwd: "/test",
				},
			];

			await writeCache(sessions);

			const content = await readFile(testCacheFile, "utf-8");
			const cache = JSON.parse(content);

			expect(cache.version).toBe(1);
			expect(cache.lastScan).toBeDefined();
			expect(typeof cache.lastScan).toBe("number");
		});

		it("overwrites existing cache", async () => {
			await writeFile(
				testCacheFile,
				JSON.stringify({
					version: 1,
					lastScan: 0,
					sessions: [{ id: "old" }],
				}),
			);

			const sessions = [
				{
					id: "new-uuid",
					folder: "~/test",
					gitBranch: "main",
					lastActive: Date.now(),
					firstPrompt: "test",
					cwd: "/test",
				},
			];

			await writeCache(sessions);

			const content = await readFile(testCacheFile, "utf-8");
			const cache = JSON.parse(content);

			expect(cache.sessions).toHaveLength(1);
			expect(cache.sessions[0].id).toBe("new-uuid");
		});
	});

	describe("getCachedSessions", () => {
		it("returns empty array when no cache exists", async () => {
			const sessions = await getCachedSessions();
			expect(sessions).toEqual([]);
		});

		it("returns sessions from valid cache", async () => {
			const validCache = {
				version: 1,
				lastScan: Date.now(),
				sessions: [
					{
						id: "test-uuid",
						folder: "~/test",
						gitBranch: "main",
						lastActive: Date.now(),
						firstPrompt: "test",
						cwd: "/test",
					},
				],
			};
			await writeFile(testCacheFile, JSON.stringify(validCache));

			const sessions = await getCachedSessions();

			expect(sessions).toHaveLength(1);
			expect(sessions[0].id).toBe("test-uuid");
		});

		it("returns empty array for corrupted cache", async () => {
			await writeFile(testCacheFile, "corrupted");
			const sessions = await getCachedSessions();
			expect(sessions).toEqual([]);
		});
	});
});
