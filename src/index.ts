#!/usr/bin/env node

import { getCachedSessions, writeCache } from "./cache.js";
import { formatSessions } from "./formatter.js";
import { runFzf } from "./fzf.js";
import { launchClaude } from "./launcher.js";
import { scanSessions } from "./scanner.js";

async function main(): Promise<void> {
	// Load cached sessions first for instant display
	let sessions = await getCachedSessions();

	// If no cache, scan synchronously
	if (sessions.length === 0) {
		sessions = await scanSessions();
		await writeCache(sessions);
	} else {
		// Background refresh: scan and update cache
		scanSessions()
			.then((freshSessions) => writeCache(freshSessions))
			.catch(() => {
				/* ignore background errors */
			});
	}

	if (sessions.length === 0) {
		console.error("No Claude Code sessions found.");
		console.error("Sessions are stored in ~/.claude/transcripts/");
		process.exit(1);
	}

	// Format sessions for fzf display
	const lines = formatSessions(sessions);

	// Run fzf and get selection
	const selectedId = await runFzf(lines);

	if (!selectedId) {
		// User cancelled (Ctrl-C or Esc)
		process.exit(0);
	}

	// Find the selected session to get its cwd
	const selectedSession = sessions.find((s) => s.id === selectedId);
	const cwd = selectedSession?.cwd;

	// Launch claude with --continue in session's cwd
	launchClaude(selectedId, cwd);
}

main().catch((err) => {
	console.error("Error:", err.message);
	process.exit(1);
});
