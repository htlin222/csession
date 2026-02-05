import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Cache, Session } from "./types.js";

const CACHE_DIR = join(homedir(), ".cache", "csession");
const CACHE_FILE = join(CACHE_DIR, "sessions.json");
const CACHE_VERSION = 1;

/**
 * Read cache from disk
 */
export async function readCache(): Promise<Cache | null> {
	try {
		const content = await readFile(CACHE_FILE, "utf-8");
		const cache = JSON.parse(content) as Cache;

		// Validate version
		if (cache.version !== CACHE_VERSION) {
			return null;
		}

		return cache;
	} catch {
		return null;
	}
}

/**
 * Write cache to disk atomically
 */
export async function writeCache(sessions: Session[]): Promise<void> {
	const cache: Cache = {
		version: CACHE_VERSION,
		lastScan: Date.now(),
		sessions,
	};

	// Ensure cache directory exists
	await mkdir(dirname(CACHE_FILE), { recursive: true });

	// Write to temp file first
	const tempFile = `${CACHE_FILE}.tmp.${process.pid}`;
	await writeFile(tempFile, JSON.stringify(cache, null, "\t"));

	// Atomic rename
	await rename(tempFile, CACHE_FILE);
}

/**
 * Get cached sessions or empty array
 */
export async function getCachedSessions(): Promise<Session[]> {
	const cache = await readCache();
	return cache?.sessions ?? [];
}
