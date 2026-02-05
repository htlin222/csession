import { execSync } from "node:child_process";

/**
 * Launch claude with the selected session
 * Uses --continue in the session's cwd (--resume requires API-stored sessions)
 */
export function launchClaude(_sessionId: string, cwd: string): never {
	// --continue resumes the most recent session in the given directory
	// --resume requires sessions to be stored in Claude's API, which local files aren't
	const args = ["--continue", "--dangerously-skip-permissions"];

	// Use execSync with inherit to replace current process behavior
	// This gives claude full control of the terminal
	try {
		execSync(`claude ${args.join(" ")}`, {
			stdio: "inherit",
			env: process.env,
			cwd: cwd,
		});
		process.exit(0);
	} catch (error) {
		// Claude exited with non-zero, which is fine
		const exitCode =
			error instanceof Error && "status" in error
				? (error as { status: number }).status
				: 1;
		process.exit(exitCode);
	}
}
