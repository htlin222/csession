import { spawnSync } from "node:child_process";

/**
 * Launch claude with the selected session
 * Uses --resume with session ID
 */
export function launchClaude(sessionId: string): never {
	// Spawn claude with --resume, inheriting stdio for full terminal control
	const result = spawnSync("claude", ["--resume", sessionId, "--dangerously-skip-permissions"], {
		stdio: "inherit",
		shell: true,
	});

	process.exit(result.status ?? 0);
}
