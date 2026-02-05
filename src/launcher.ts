import { execaSync } from "execa";

/**
 * Launch claude --continue in session's directory
 * --continue works from spawned process, --resume doesn't (unknown reason)
 */
export function launchClaude(cwd: string): never {
	try {
		execaSync("claude", ["--continue", "--dangerously-skip-permissions"], {
			stdio: "inherit",
			cwd,
		});
		process.exit(0);
	} catch (error) {
		const exitCode = (error as { exitCode?: number }).exitCode ?? 1;
		process.exit(exitCode);
	}
}
