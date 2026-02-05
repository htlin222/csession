import { execaSync } from "execa";

/**
 * Launch claude with the selected session
 * Uses --resume with session ID
 */
export function launchClaude(sessionId: string): never {
	try {
		// Use execa which handles TTY/stdio better
		execaSync("claude", ["--resume", sessionId, "--dangerously-skip-permissions"], {
			stdio: "inherit",
			shell: true,
		});
		process.exit(0);
	} catch (error) {
		// Claude exited with error or user cancelled
		const exitCode = (error as { exitCode?: number }).exitCode ?? 1;
		process.exit(exitCode);
	}
}
