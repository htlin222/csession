import { spawn } from "node:child_process";

const FZF_ARGS = [
	"--ansi",
	"--reverse",
	"--no-sort",
	"--delimiter",
	"\t",
	"--with-nth",
	"2..", // Hide the ID column, show rest
	"--header",
	" csession - type to search, enter to resume",
	"--preview-window",
	"hidden",
	"--color",
	"fg:#cdd6f4,bg:#1e1e2e,hl:#f38ba8,fg+:#cdd6f4,bg+:#313244,hl+:#f38ba8,info:#cba6f7,prompt:#f5c2e7,pointer:#f5e0dc,marker:#b4befe,spinner:#f5e0dc,header:#94e2d5",
];

/**
 * Run fzf with session lines and return selected session ID
 */
export function runFzf(lines: string[]): Promise<string | null> {
	return new Promise((resolve) => {
		const fzf = spawn("fzf", FZF_ARGS, {
			stdio: ["pipe", "pipe", "inherit"],
		});

		let output = "";

		fzf.stdout.on("data", (data) => {
			output += data.toString();
		});

		fzf.on("close", (code) => {
			if (code !== 0 || !output.trim()) {
				resolve(null);
				return;
			}

			// Extract session ID (first field before tab)
			const selected = output.trim();
			const sessionId = selected.split("\t")[0];
			resolve(sessionId || null);
		});

		fzf.on("error", (err) => {
			if ((err as NodeJS.ErrnoException).code === "ENOENT") {
				console.error("Error: fzf not found. Please install fzf first.");
				console.error("  brew install fzf  # macOS");
				console.error("  apt install fzf   # Ubuntu/Debian");
			} else {
				console.error("Error spawning fzf:", err.message);
			}
			resolve(null);
		});

		// Write lines to fzf stdin
		fzf.stdin.write(lines.join("\n"));
		fzf.stdin.end();
	});
}
