import { readFile, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, normalize } from "node:path";
import type { FileInfo, Session } from "./types.js";

// Transcripts contains resumable sessions, projects contains historical (non-resumable)
const CLAUDE_TRANSCRIPTS_DIR = join(homedir(), ".claude", "transcripts");
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB limit for safety
const MIN_FILE_SIZE = 512; // 512B minimum
const MAX_AGE_HOURS = 24; // Only show sessions from last 24 hours (older ones may not be resumable)
const MAX_LINES_TO_PARSE = 1000; // Only parse first 1000 lines for speed

/**
 * Decode folder name from project path
 * Claude encodes paths: / → -, . → - (dot prefix becomes double dash)
 * e.g., "-Users-htlin--dotfiles" → "/Users/htlin/.dotfiles" → "~/.dotfiles"
 */
export function decodeFolderName(encodedPath: string): string {
	if (!encodedPath || typeof encodedPath !== "string") {
		return "unknown";
	}

	// Replace leading dash with / and single dashes with /
	// But double dash (--) represents /. (dot-prefixed file/folder)
	const decoded = encodedPath
		.replace(/^-/, "/")
		.replace(/--/g, "/.")
		.replace(/-/g, "/");
	const home = homedir();

	// Replace home directory with ~
	if (decoded.startsWith(home)) {
		const rest = decoded.slice(home.length);
		// Handle home directory itself (empty rest or just /)
		if (!rest || rest === "/") {
			return "~";
		}
		return `~${rest}`;
	}
	return decoded;
}

/**
 * Shorten a full path by replacing home directory with ~
 */
export function shortenPath(fullPath: string): string {
	if (!fullPath || typeof fullPath !== "string") {
		return "unknown";
	}
	const home = homedir();
	if (fullPath.startsWith(home)) {
		return `~${fullPath.slice(home.length)}`;
	}
	return fullPath;
}

/**
 * Clean up prompt text by removing system artifacts
 */
export function cleanPrompt(text: string): string {
	if (!text || typeof text !== "string") {
		return "";
	}

	return (
		text
			.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
			.replace(/<[^>]+>/g, "") // Remove any remaining XML/HTML tags
			.replace(/\[Request interrupted[^\]]*\]/g, "") // Remove interruption notices
			.trim()
			.split("\n")
			.map((line) => line.trim())
			.filter((line) => line.length > 0)[0] || ""
	);
}

/**
 * Extract first user message from session entry
 */
export function extractUserMessage(entry: unknown): string {
	if (!entry || typeof entry !== "object") {
		return "";
	}

	const obj = entry as Record<string, unknown>;

	if (obj.type !== "user") {
		return "";
	}

	if (typeof obj.message === "string") {
		return obj.message;
	}

	if (obj.message && typeof obj.message === "object") {
		const msg = obj.message as Record<string, unknown>;
		const content = msg.content;

		if (typeof content === "string") {
			return content;
		}

		if (Array.isArray(content)) {
			const textBlock = content.find(
				(b): b is { type: string; text: string } =>
					typeof b === "object" &&
					b !== null &&
					(b as { type?: string }).type === "text",
			);
			if (textBlock?.text) {
				return textBlock.text;
			}
		}
	}

	return "";
}

/**
 * Validate UUID format for session IDs
 */
export function isValidUUID(id: string): boolean {
	return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
		id,
	);
}

/**
 * Safely parse JSON line with size limit
 */
function safeParseJSON(line: string): unknown | null {
	if (line.length > 1024 * 1024) {
		// Skip lines > 1MB
		return null;
	}
	try {
		return JSON.parse(line);
	} catch {
		return null;
	}
}

/**
 * Find all .jsonl session files in ~/.claude/transcripts/
 * Transcripts are named: projectname_YYYYMMDD_HHMMSS_shortid.jsonl
 * Multiple files can exist for the same session - we keep the most recent per session
 */
export async function findSessionFiles(
	transcriptsDir: string = CLAUDE_TRANSCRIPTS_DIR,
): Promise<FileInfo[]> {
	const sessionFiles = new Map<string, FileInfo>(); // sessionId -> most recent file

	try {
		// Validate path is within expected location
		const normalizedPath = normalize(transcriptsDir);
		if (!normalizedPath.includes(".claude")) {
			return [];
		}

		const entries = await readdir(normalizedPath);

		for (const entry of entries) {
			if (!entry.endsWith(".jsonl")) continue;

			const filePath = join(normalizedPath, entry);

			try {
				const fileStat = await stat(filePath);

				// Skip files that are too large or too small
				if (fileStat.size > MAX_FILE_SIZE) continue;
				if (fileStat.size < MIN_FILE_SIZE) continue;

				// Skip files older than MAX_AGE_HOURS (they may not be resumable)
				const ageMs = Date.now() - fileStat.mtimeMs;
				const ageHours = ageMs / (1000 * 60 * 60);
				if (ageHours > MAX_AGE_HOURS) continue;

				// Extract short session ID from filename (last part before .jsonl)
				// Format: projectname_YYYYMMDD_HHMMSS_shortid.jsonl
				const parts = entry.slice(0, -6).split("_"); // Remove .jsonl
				if (parts.length < 4) continue;

				const shortId = parts[parts.length - 1];
				if (!/^[0-9a-f]{8}$/i.test(shortId)) continue;

				// Use short ID as key, keep most recent file per session
				const existing = sessionFiles.get(shortId);
				if (!existing || fileStat.mtimeMs > existing.mtime) {
					sessionFiles.set(shortId, {
						path: filePath,
						mtime: fileStat.mtimeMs,
					});
				}
			} catch {
				// Skip inaccessible files
			}
		}
	} catch {
		// Transcripts directory doesn't exist
	}

	return Array.from(sessionFiles.values());
}

/**
 * Parse a session .jsonl file from transcripts and extract session info
 * Transcript filename format: projectname_YYYYMMDD_HHMMSS_shortid.jsonl
 */
export async function parseSessionFile(
	filePath: string,
	mtime: number,
): Promise<Session | null> {
	try {
		// Validate path
		const normalizedPath = normalize(filePath);
		if (!normalizedPath.includes(".claude")) {
			return null;
		}

		const content = await readFile(normalizedPath, "utf-8");
		const lines = content.trim().split("\n").slice(0, MAX_LINES_TO_PARSE);

		let sessionId: string | null = null;
		let cwd: string | null = null;
		let gitBranch = "HEAD";
		let firstPrompt = "";

		// Extract project name from filename (first part before date)
		// Format: projectname_YYYYMMDD_HHMMSS_shortid.jsonl
		const filename = basename(normalizedPath, ".jsonl");
		const parts = filename.split("_");
		// Project name is everything except last 3 parts (date, time, shortid)
		const projectName = parts.slice(0, -3).join("_") || "unknown";

		for (const line of lines) {
			const entry = safeParseJSON(line);
			if (!entry || typeof entry !== "object") continue;

			const obj = entry as Record<string, unknown>;

			// Get sessionId from file content
			if (typeof obj.sessionId === "string" && !sessionId) {
				sessionId = obj.sessionId;
			}

			// Get cwd
			if (typeof obj.cwd === "string" && !cwd) {
				cwd = obj.cwd;
			}

			// Get git branch
			if (typeof obj.gitBranch === "string") {
				gitBranch = obj.gitBranch;
			}

			// Get first user message
			if (!firstPrompt) {
				const message = extractUserMessage(entry);
				if (message) {
					firstPrompt = message;
				}
			}

			// Early exit if we have all the info we need
			if (sessionId && cwd && firstPrompt && gitBranch !== "HEAD") {
				break;
			}
		}

		if (!sessionId) {
			return null;
		}

		// Clean up first prompt
		firstPrompt = cleanPrompt(firstPrompt);

		// Use cwd as folder display, fall back to project name
		const folder = cwd ? shortenPath(cwd) : projectName;

		return {
			id: sessionId,
			folder,
			gitBranch,
			lastActive: mtime,
			firstPrompt: firstPrompt || "(no prompt)",
			cwd: cwd || projectName,
		};
	} catch {
		return null;
	}
}

/**
 * Scan all sessions with parallel processing
 */
export async function scanSessions(projectsDir?: string): Promise<Session[]> {
	const files = await findSessionFiles(projectsDir);

	// Process files in parallel batches for optimal performance
	const BATCH_SIZE = 50;
	const sessions: Session[] = [];

	for (let i = 0; i < files.length; i += BATCH_SIZE) {
		const batch = files.slice(i, i + BATCH_SIZE);
		const batchResults = await Promise.all(
			batch.map((file) => parseSessionFile(file.path, file.mtime)),
		);

		for (const session of batchResults) {
			if (session) {
				sessions.push(session);
			}
		}
	}

	// Sort by lastActive descending (most recent first)
	sessions.sort((a, b) => b.lastActive - a.lastActive);

	return sessions;
}
