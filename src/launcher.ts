import { execSync } from "node:child_process";

/**
 * Launch claude with the selected session
 * Uses --resume with session ID (works for recent sessions)
 */
export function launchClaude(sessionId: string): never {
	const args = ["--resume", sessionId, "--dangerously-skip-permissions"];

	// Use execSync with inherit to replace current process behavior
	// This gives claude full control of the terminal
	try {
		execSync(`claude ${args.join(" ")}`, {
			stdio: "inherit",
			env: process.env,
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
