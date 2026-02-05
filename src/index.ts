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

	// Find selected session to get its cwd
	const session = sessions.find((s) => s.id === selectedId);
	if (!session?.cwd) {
		console.error("Session directory not found");
		process.exit(1);
	}

	// Launch claude --continue in session's directory
	launchClaude(session.cwd);
}

main().catch((err) => {
	console.error("Error:", err.message);
	process.exit(1);
});
