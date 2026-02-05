import { mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	cleanPrompt,
	decodeFolderName,
	extractUserMessage,
	findSessionFiles,
	isValidUUID,
	parseSessionFile,
	scanSessions,
	shortenPath,
} from "./scanner.js";

// Helper to create valid session content (>512B to pass MIN_FILE_SIZE filter)
// Must include sessionId for transcript format
function createSessionContent(
	sessionId: string,
	overrides: Record<string, unknown> = {},
): string {
	const base = {
		sessionId,
		type: "user",
		message: "Test message",
		cwd: "/test",
		gitBranch: "main",
		padding: "x".repeat(600), // Ensure >512B
		...overrides,
	};
	return JSON.stringify(base);
}

// Helper to create transcript filename
// Format: projectname_YYYYMMDD_HHMMSS_shortid.jsonl
function createTranscriptFilename(
	projectName: string,
	sessionId: string,
): string {
	const shortId = sessionId.slice(0, 8);
	const now = new Date();
	const date = now.toISOString().slice(0, 10).replace(/-/g, "");
	const time = now.toISOString().slice(11, 19).replace(/:/g, "");
	return `${projectName}_${date}_${time}_${shortId}.jsonl`;
}

describe("decodeFolderName", () => {
	it("decodes simple path", () => {
		// Note: this test is environment-dependent since it uses homedir()
		// The function converts -Users-htlin-project to ~/project on macOS
		const result = decodeFolderName("-tmp-test");
		expect(result).toBe("/tmp/test");
	});

	it("decodes dot-prefixed folders (double dash)", () => {
		const result = decodeFolderName("-tmp--dotfile");
		expect(result).toBe("/tmp/.dotfile");
	});

	it("decodes multiple dot-prefixed segments", () => {
		const result = decodeFolderName("-tmp--config--nvim");
		expect(result).toBe("/tmp/.config/.nvim");
	});

	it("returns 'unknown' for empty input", () => {
		expect(decodeFolderName("")).toBe("unknown");
	});

	it("returns 'unknown' for null-ish input", () => {
		expect(decodeFolderName(null as unknown as string)).toBe("unknown");
		expect(decodeFolderName(undefined as unknown as string)).toBe("unknown");
	});
});

describe("cleanPrompt", () => {
	it("removes system-reminder tags", () => {
		const input =
			"<system-reminder>some internal stuff</system-reminder>Hello world";
		expect(cleanPrompt(input)).toBe("Hello world");
	});

	it("removes XML tags but keeps content", () => {
		const input = "<command-message>brainstorming</command-message>";
		expect(cleanPrompt(input)).toBe("brainstorming");
	});

	it("removes XML tags from mixed content", () => {
		const input = "Hello <tag>world</tag>";
		expect(cleanPrompt(input)).toBe("Hello world");
	});

	it("removes request interrupted notices", () => {
		const input = "[Request interrupted by user for tool use]Real message";
		expect(cleanPrompt(input)).toBe("Real message");
	});

	it("takes first non-empty line", () => {
		const input = "\n\n  First line  \nSecond line";
		expect(cleanPrompt(input)).toBe("First line");
	});

	it("handles empty input", () => {
		expect(cleanPrompt("")).toBe("");
		expect(cleanPrompt(null as unknown as string)).toBe("");
	});

	it("handles multiline system reminders", () => {
		const input = `<system-reminder>
      line 1
      line 2
    </system-reminder>Actual content`;
		expect(cleanPrompt(input)).toBe("Actual content");
	});
});

describe("extractUserMessage", () => {
	it("extracts string message", () => {
		const entry = { type: "user", message: "Hello" };
		expect(extractUserMessage(entry)).toBe("Hello");
	});

	it("extracts content from structured message", () => {
		const entry = { type: "user", message: { content: "Hello" } };
		expect(extractUserMessage(entry)).toBe("Hello");
	});

	it("extracts text from array content", () => {
		const entry = {
			type: "user",
			message: {
				content: [
					{ type: "text", text: "Hello world" },
					{ type: "image", data: "..." },
				],
			},
		};
		expect(extractUserMessage(entry)).toBe("Hello world");
	});

	it("returns empty for non-user type", () => {
		const entry = { type: "assistant", message: "Hello" };
		expect(extractUserMessage(entry)).toBe("");
	});

	it("returns empty for null/undefined", () => {
		expect(extractUserMessage(null)).toBe("");
		expect(extractUserMessage(undefined)).toBe("");
	});

	it("returns empty for invalid object", () => {
		expect(extractUserMessage({})).toBe("");
		expect(extractUserMessage({ type: "user" })).toBe("");
	});
});

describe("isValidUUID", () => {
	it("validates correct UUIDs", () => {
		expect(isValidUUID("12345678-1234-1234-1234-123456789abc")).toBe(true);
		expect(isValidUUID("ABCDEF12-ABCD-ABCD-ABCD-ABCDEF123456")).toBe(true);
	});

	it("rejects invalid UUIDs", () => {
		expect(isValidUUID("")).toBe(false);
		expect(isValidUUID("not-a-uuid")).toBe(false);
		expect(isValidUUID("12345678-1234-1234-1234")).toBe(false);
		expect(isValidUUID("12345678-1234-1234-1234-123456789abcdef")).toBe(false);
		expect(isValidUUID("12345678_1234_1234_1234_123456789abc")).toBe(false);
	});
});

describe("findSessionFiles", () => {
	const testDir = join(
		tmpdir(),
		`csession-test-${process.pid}`,
		".claude",
		"transcripts",
	);

	beforeEach(async () => {
		await mkdir(testDir, { recursive: true });
	});

	afterEach(async () => {
		await rm(join(tmpdir(), `csession-test-${process.pid}`), {
			recursive: true,
			force: true,
		});
	});

	it("returns empty array for non-existent directory", async () => {
		const files = await findSessionFiles("/nonexistent/.claude/transcripts");
		expect(files).toEqual([]);
	});

	it("returns empty array for path without .claude", async () => {
		const files = await findSessionFiles("/tmp/not-claude");
		expect(files).toEqual([]);
	});

	it("finds transcript files with valid format", async () => {
		const sessionId = "12345678-1234-1234-1234-123456789abc";
		const filename = createTranscriptFilename("testproject", sessionId);

		await writeFile(join(testDir, filename), createSessionContent(sessionId));
		// Invalid format - no shortid
		await writeFile(join(testDir, "invalid.jsonl"), "{}");
		await writeFile(join(testDir, "readme.md"), "test");

		const files = await findSessionFiles(testDir);

		expect(files).toHaveLength(1);
		expect(files[0].path).toContain("12345678");
	});

	it("keeps only most recent file per session", async () => {
		const sessionId = "12345678-1234-1234-1234-123456789abc";

		// Create two files for the same session
		await writeFile(
			join(testDir, "project_20260101_100000_12345678.jsonl"),
			createSessionContent(sessionId),
		);
		await writeFile(
			join(testDir, "project_20260102_100000_12345678.jsonl"),
			createSessionContent(sessionId),
		);

		const files = await findSessionFiles(testDir);

		// Should only return one file (most recent)
		expect(files).toHaveLength(1);
	});
});

describe("parseSessionFile", () => {
	const testDir = join(
		tmpdir(),
		`csession-parse-${process.pid}`,
		".claude",
		"transcripts",
	);
	const validUUID = "12345678-1234-1234-1234-123456789abc";

	beforeEach(async () => {
		await mkdir(testDir, { recursive: true });
	});

	afterEach(async () => {
		await rm(join(tmpdir(), `csession-parse-${process.pid}`), {
			recursive: true,
			force: true,
		});
	});

	it("parses valid transcript file", async () => {
		const filename = "testproject_20260101_120000_12345678.jsonl";
		const filePath = join(testDir, filename);
		const content = [
			JSON.stringify({
				sessionId: validUUID,
				cwd: "/tmp/test",
				gitBranch: "main",
			}),
			JSON.stringify({ type: "user", message: "Hello world" }),
		].join("\n");

		await writeFile(filePath, content);

		const session = await parseSessionFile(filePath, Date.now());

		expect(session).not.toBeNull();
		expect(session?.id).toBe(validUUID);
		expect(session?.folder).toBe("/tmp/test");
		expect(session?.gitBranch).toBe("main");
		expect(session?.firstPrompt).toBe("Hello world");
	});

	it("returns null for non-.claude path", async () => {
		const session = await parseSessionFile("/tmp/other/file.jsonl", Date.now());
		expect(session).toBeNull();
	});

	it("returns null when sessionId is missing", async () => {
		const filename = "testproject_20260101_120000_12345678.jsonl";
		const filePath = join(testDir, filename);
		await writeFile(filePath, JSON.stringify({ cwd: "/test" }));

		const session = await parseSessionFile(filePath, Date.now());
		expect(session).toBeNull();
	});

	it("handles malformed JSON lines gracefully", async () => {
		const filename = "testproject_20260101_120000_12345678.jsonl";
		const filePath = join(testDir, filename);
		const content = [
			"not json",
			JSON.stringify({
				sessionId: validUUID,
				type: "user",
				message: "Valid message",
			}),
			"{ broken",
		].join("\n");

		await writeFile(filePath, content);

		const session = await parseSessionFile(filePath, Date.now());

		expect(session).not.toBeNull();
		expect(session?.firstPrompt).toBe("Valid message");
	});

	it("extracts structured message content", async () => {
		const filename = "testproject_20260101_120000_12345678.jsonl";
		const filePath = join(testDir, filename);
		const content = JSON.stringify({
			sessionId: validUUID,
			type: "user",
			message: {
				content: [{ type: "text", text: "Structured content" }],
			},
		});

		await writeFile(filePath, content);

		const session = await parseSessionFile(filePath, Date.now());

		expect(session?.firstPrompt).toBe("Structured content");
	});

	it("defaults to (no prompt) when no user message found", async () => {
		const filename = "testproject_20260101_120000_12345678.jsonl";
		const filePath = join(testDir, filename);
		const content = JSON.stringify({
			sessionId: validUUID,
			type: "assistant",
			message: "Response",
		});

		await writeFile(filePath, content);

		const session = await parseSessionFile(filePath, Date.now());

		expect(session?.firstPrompt).toBe("(no prompt)");
	});
});

describe("scanSessions", () => {
	const testDir = join(
		tmpdir(),
		`csession-scan-${process.pid}`,
		".claude",
		"transcripts",
	);

	beforeEach(async () => {
		await mkdir(testDir, { recursive: true });
	});

	afterEach(async () => {
		await rm(join(tmpdir(), `csession-scan-${process.pid}`), {
			recursive: true,
			force: true,
		});
	});

	it("returns empty array for empty transcripts directory", async () => {
		const sessions = await scanSessions(testDir);
		expect(sessions).toEqual([]);
	});

	it("scans and sorts sessions by lastActive", async () => {
		const uuid1 = "11111111-1111-1111-1111-111111111111";
		const uuid2 = "22222222-2222-2222-2222-222222222222";

		await writeFile(
			join(testDir, "project_20260101_100000_11111111.jsonl"),
			createSessionContent(uuid1, { message: "First" }),
		);

		// Small delay to ensure different mtimes
		await new Promise((r) => setTimeout(r, 10));

		await writeFile(
			join(testDir, "project_20260101_100001_22222222.jsonl"),
			createSessionContent(uuid2, { message: "Second" }),
		);

		const sessions = await scanSessions(testDir);

		expect(sessions).toHaveLength(2);
		// Most recent first
		expect(sessions[0].id).toBe(uuid2);
		expect(sessions[1].id).toBe(uuid1);
	});
});
