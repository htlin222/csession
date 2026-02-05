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
} from "./scanner.js";

// Helper to create valid session content (>1KB to pass MIN_FILE_SIZE filter)
function createSessionContent(overrides: Record<string, unknown> = {}): string {
	const base = {
		type: "user",
		message: "Test message",
		cwd: "/test",
		gitBranch: "main",
		padding: "x".repeat(1024), // Ensure >1KB
		...overrides,
	};
	return JSON.stringify(base);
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
		"projects",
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
		const files = await findSessionFiles("/nonexistent/.claude/projects");
		expect(files).toEqual([]);
	});

	it("returns empty array for path without .claude", async () => {
		const files = await findSessionFiles("/tmp/not-claude");
		expect(files).toEqual([]);
	});

	it("finds .jsonl files with valid UUID names", async () => {
		const projectDir = join(testDir, "-tmp-test");
		await mkdir(projectDir, { recursive: true });

		const validUUID = "12345678-1234-1234-1234-123456789abc";
		await writeFile(
			join(projectDir, `${validUUID}.jsonl`),
			createSessionContent(),
		);
		await writeFile(join(projectDir, "invalid.jsonl"), createSessionContent());
		await writeFile(join(projectDir, "readme.md"), "test");

		const files = await findSessionFiles(testDir);

		expect(files).toHaveLength(1);
		expect(files[0].path).toContain(validUUID);
	});

	it("skips subagents directory", async () => {
		const projectDir = join(testDir, "-tmp-test");
		const subagentsDir = join(projectDir, "subagents");
		await mkdir(subagentsDir, { recursive: true });

		const validUUID = "12345678-1234-1234-1234-123456789abc";
		await writeFile(
			join(subagentsDir, `${validUUID}.jsonl`),
			createSessionContent(),
		);

		const files = await findSessionFiles(testDir);

		expect(files).toHaveLength(0);
	});
});

describe("parseSessionFile", () => {
	const testDir = join(
		tmpdir(),
		`csession-parse-${process.pid}`,
		".claude",
		"projects",
	);
	const validUUID = "12345678-1234-1234-1234-123456789abc";

	beforeEach(async () => {
		await mkdir(join(testDir, "-tmp-test"), { recursive: true });
	});

	afterEach(async () => {
		await rm(join(tmpdir(), `csession-parse-${process.pid}`), {
			recursive: true,
			force: true,
		});
	});

	it("parses valid session file", async () => {
		const filePath = join(testDir, "-tmp-test", `${validUUID}.jsonl`);
		const content = [
			JSON.stringify({ cwd: "/tmp/test", gitBranch: "main" }),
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

	it("returns null for invalid UUID filename", async () => {
		const filePath = join(testDir, "-tmp-test", "invalid.jsonl");
		await writeFile(filePath, "{}");

		const session = await parseSessionFile(filePath, Date.now());
		expect(session).toBeNull();
	});

	it("handles malformed JSON lines gracefully", async () => {
		const filePath = join(testDir, "-tmp-test", `${validUUID}.jsonl`);
		const content = [
			"not json",
			JSON.stringify({ type: "user", message: "Valid message" }),
			"{ broken",
		].join("\n");

		await writeFile(filePath, content);

		const session = await parseSessionFile(filePath, Date.now());

		expect(session).not.toBeNull();
		expect(session?.firstPrompt).toBe("Valid message");
	});

	it("extracts structured message content", async () => {
		const filePath = join(testDir, "-tmp-test", `${validUUID}.jsonl`);
		const content = JSON.stringify({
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
		const filePath = join(testDir, "-tmp-test", `${validUUID}.jsonl`);
		const content = JSON.stringify({ type: "assistant", message: "Response" });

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
		"projects",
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

	it("returns empty array for empty projects directory", async () => {
		const sessions = await scanSessions(testDir);
		expect(sessions).toEqual([]);
	});

	it("scans and sorts sessions by lastActive", async () => {
		const projectDir = join(testDir, "-tmp-test");
		await mkdir(projectDir, { recursive: true });

		const uuid1 = "11111111-1111-1111-1111-111111111111";
		const uuid2 = "22222222-2222-2222-2222-222222222222";

		await writeFile(
			join(projectDir, `${uuid1}.jsonl`),
			createSessionContent({ message: "First" }),
		);

		// Small delay to ensure different mtimes
		await new Promise((r) => setTimeout(r, 10));

		await writeFile(
			join(projectDir, `${uuid2}.jsonl`),
			createSessionContent({ message: "Second" }),
		);

		const sessions = await scanSessions(testDir);

		expect(sessions).toHaveLength(2);
		// Most recent first
		expect(sessions[0].id).toBe(uuid2);
		expect(sessions[1].id).toBe(uuid1);
	});
});
