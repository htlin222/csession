import { readFile, readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, normalize } from "node:path";
import type { FileInfo, Session } from "./types.js";

const CLAUDE_PROJECTS_DIR = join(homedir(), ".claude", "projects");
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB limit for safety
const MIN_FILE_SIZE = 1024; // 1KB minimum - smaller files are likely incomplete
const MAX_AGE_DAYS = 90; // Skip sessions older than 90 days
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
 * Find all .jsonl session files in ~/.claude/projects/
 */
export async function findSessionFiles(
	projectsDir: string = CLAUDE_PROJECTS_DIR,
): Promise<FileInfo[]> {
	const files: FileInfo[] = [];

	try {
		// Validate path is within expected location
		const normalizedPath = normalize(projectsDir);
		if (!normalizedPath.includes(".claude")) {
			return files;
		}

		const projects = await readdir(normalizedPath);

		// Process directories in parallel for speed
		const projectPromises = projects.map(async (project) => {
			const projectPath = join(normalizedPath, project);
			const projectFiles: FileInfo[] = [];

			try {
				const projectStat = await stat(projectPath);
				if (!projectStat.isDirectory()) return projectFiles;

				const entries = await readdir(projectPath);

				for (const entry of entries) {
					// Skip subagents directory and non-jsonl files
					if (entry === "subagents" || !entry.endsWith(".jsonl")) continue;

					// Validate filename looks like a UUID
					const sessionId = entry.slice(0, -6); // Remove .jsonl
					if (!isValidUUID(sessionId)) continue;

					const filePath = join(projectPath, entry);
					const fileStat = await stat(filePath);

					// Skip files that are too large or too small
					if (fileStat.size > MAX_FILE_SIZE) continue;
					if (fileStat.size < MIN_FILE_SIZE) continue;

					// Skip files older than MAX_AGE_DAYS
					const ageMs = Date.now() - fileStat.mtimeMs;
					const ageDays = ageMs / (1000 * 60 * 60 * 24);
					if (ageDays > MAX_AGE_DAYS) continue;

					projectFiles.push({
						path: filePath,
						mtime: fileStat.mtimeMs,
					});
				}
			} catch {
				// Skip inaccessible directories
			}

			return projectFiles;
		});

		const results = await Promise.all(projectPromises);
		for (const projectFiles of results) {
			files.push(...projectFiles);
		}
	} catch {
		// Projects directory doesn't exist
	}

	return files;
}

/**
 * Parse a session .jsonl file and extract session info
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

		let cwd: string | null = null;
		let gitBranch = "HEAD";
		let firstPrompt = "";

		// Extract session ID from filename (UUID.jsonl)
		const filename = basename(normalizedPath, ".jsonl");
		if (!isValidUUID(filename)) {
			return null;
		}
		const sessionId = filename;

		// Extract folder from parent directory name
		const projectDir = basename(dirname(normalizedPath));
		const folder = decodeFolderName(projectDir);

		for (const line of lines) {
			const entry = safeParseJSON(line);
			if (!entry || typeof entry !== "object") continue;

			const obj = entry as Record<string, unknown>;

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
			if (cwd && firstPrompt && gitBranch !== "HEAD") {
				break;
			}
		}

		// Clean up first prompt
		firstPrompt = cleanPrompt(firstPrompt);

		return {
			id: sessionId,
			folder,
			gitBranch,
			lastActive: mtime,
			firstPrompt: firstPrompt || "(no prompt)",
			cwd: cwd || folder,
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
