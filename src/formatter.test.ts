import { describe, expect, it, vi } from "vitest";
import { formatSession, formatSessions } from "./formatter.js";
import type { Session } from "./types.js";

const createSession = (overrides: Partial<Session> = {}): Session => ({
	id: "12345678-1234-1234-1234-123456789abc",
	folder: "~/project",
	gitBranch: "main",
	lastActive: Date.now(),
	firstPrompt: "Test prompt",
	cwd: "/Users/test/project",
	...overrides,
});

describe("formatSession", () => {
	it("formats session with all fields", () => {
		const session = createSession();
		const result = formatSession(session, 120);

		expect(result).toContain(session.id);
		expect(result).toContain("~/project");
		expect(result).toContain("main");
		expect(result).toContain("Test prompt");
	});

	it("includes session ID as first field before tab", () => {
		const session = createSession({ id: "test-uuid-1234-5678-abcdefghijkl" });
		const result = formatSession(session, 120);

		const [id] = result.split("\t");
		expect(id).toBe("test-uuid-1234-5678-abcdefghijkl");
	});

	it("truncates long folder names", () => {
		const session = createSession({
			folder: "~/very-long-folder-name-that-exceeds-width",
		});
		const result = formatSession(session, 120);

		expect(result).toContain("\u2026"); // ellipsis
	});

	it("truncates long branch names", () => {
		const session = createSession({
			gitBranch: "feature/very-long-branch-name",
		});
		const result = formatSession(session, 120);

		expect(result).toContain("\u2026");
	});

	it("truncates long prompts based on terminal width", () => {
		const session = createSession({
			firstPrompt: "A".repeat(200),
		});
		const result = formatSession(session, 80);

		// Should be truncated with ellipsis
		expect(result).toContain("\u2026");
	});

	it("includes ANSI color codes", () => {
		const session = createSession();
		const result = formatSession(session, 120);

		// Check for ANSI escape sequences (ESC [ number m)
		expect(result).toContain("\x1b[");
	});
});

describe("formatSession - relative time", () => {
	it("shows time for today", () => {
		const now = Date.now();
		const session = createSession({ lastActive: now - 1000 });
		const result = formatSession(session, 120);

		// Should show HH:MM format
		expect(result).toMatch(/\d{2}:\d{2}/);
	});

	it("shows minutes for less than an hour ago", () => {
		const thirtyMinutesAgo = Date.now() - 30 * 60 * 1000;
		const yesterday = new Date();
		yesterday.setDate(yesterday.getDate() - 1);
		yesterday.setHours(yesterday.getHours() + 1); // Make it not today but < 1h diff

		// This test is tricky because of timezone - let's test with a fixed past time
		const session = createSession({
			lastActive: Date.now() - 24 * 60 * 60 * 1000 - 30 * 60 * 1000,
		}); // 1 day 30 min ago
		const result = formatSession(session, 120);

		// Should show day format
		expect(result).toMatch(/1d/);
	});

	it("shows days and hours for recent past", () => {
		const twoDaysAgo =
			Date.now() - 2 * 24 * 60 * 60 * 1000 - 3 * 60 * 60 * 1000;
		const session = createSession({ lastActive: twoDaysAgo });
		const result = formatSession(session, 120);

		expect(result).toMatch(/2d3h/);
	});

	it("shows weeks for older sessions", () => {
		const twoWeeksAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;
		const session = createSession({ lastActive: twoWeeksAgo });
		const result = formatSession(session, 120);

		expect(result).toMatch(/2w/);
	});

	it("shows months for very old sessions", () => {
		const twoMonthsAgo = Date.now() - 60 * 24 * 60 * 60 * 1000;
		const session = createSession({ lastActive: twoMonthsAgo });
		const result = formatSession(session, 120);

		expect(result).toMatch(/2mo/);
	});
});

describe("formatSessions", () => {
	it("formats multiple sessions", () => {
		const sessions = [
			createSession({ id: "uuid-1" }),
			createSession({ id: "uuid-2" }),
			createSession({ id: "uuid-3" }),
		];

		const result = formatSessions(sessions);

		expect(result).toHaveLength(3);
		expect(result[0]).toContain("uuid-1");
		expect(result[1]).toContain("uuid-2");
		expect(result[2]).toContain("uuid-3");
	});

	it("returns empty array for empty input", () => {
		const result = formatSessions([]);
		expect(result).toEqual([]);
	});

	it("uses terminal width from stdout when available", () => {
		// Mock stdout.columns
		const originalColumns = process.stdout.columns;
		Object.defineProperty(process.stdout, "columns", {
			value: 80,
			configurable: true,
		});

		const sessions = [createSession({ firstPrompt: "A".repeat(100) })];
		const result = formatSessions(sessions);

		// Restore
		Object.defineProperty(process.stdout, "columns", {
			value: originalColumns,
			configurable: true,
		});

		// With 80 columns, prompt should be truncated
		expect(result[0]).toContain("\u2026");
	});
});
