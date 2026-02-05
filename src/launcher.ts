import { execSync } from "node:child_process";

/**
 * Launch claude with the selected session
 * Uses --continue in the session's cwd directory
 */
export function launchClaude(sessionId: string, cwd?: string): never {
	// Use --continue in the session's cwd, which resumes the most recent session there
	// --resume with session ID seems to require API-stored sessions
	const args = ["--continue", "--dangerously-skip-permissions"];

	const workingDir = cwd || process.cwd();

	// Use execSync with inherit to replace current process behavior
	// This gives claude full control of the terminal
	try {
		execSync(`claude ${args.join(" ")}`, {
			stdio: "inherit",
			env: process.env,
			cwd: workingDir,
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
