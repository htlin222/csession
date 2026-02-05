import type { Session } from "./types.js";

// ANSI color codes
const colors = {
	reset: "\x1b[0m",
	dim: "\x1b[2m",
	bold: "\x1b[1m",
	blue: "\x1b[34m",
	cyan: "\x1b[36m",
	green: "\x1b[32m",
	yellow: "\x1b[33m",
	magenta: "\x1b[35m",
};

/**
 * Format relative time
 * - Today: shows time (14:30)
 * - Recent: shows days/hours (3d2h)
 * - Older: shows days (5d)
 */
function formatRelativeTime(timestamp: number): string {
	const now = Date.now();
	const diff = now - timestamp;

	const minutes = Math.floor(diff / 60000);
	const hours = Math.floor(diff / 3600000);
	const days = Math.floor(diff / 86400000);

	// Today - show time
	const date = new Date(timestamp);
	const today = new Date();
	if (
		date.getDate() === today.getDate() &&
		date.getMonth() === today.getMonth() &&
		date.getFullYear() === today.getFullYear()
	) {
		return date.toLocaleTimeString("en-US", {
			hour: "2-digit",
			minute: "2-digit",
			hour12: false,
		});
	}

	// Less than an hour
	if (minutes < 60) {
		return `${minutes}m`;
	}

	// Less than a day
	if (hours < 24) {
		return `${hours}h`;
	}

	// Less than a week
	if (days < 7) {
		const remainingHours = Math.floor((diff % 86400000) / 3600000);
		if (remainingHours > 0) {
			return `${days}d${remainingHours}h`;
		}
		return `${days}d`;
	}

	// Weeks
	const weeks = Math.floor(days / 7);
	if (weeks < 4) {
		return `${weeks}w`;
	}

	// Months
	const months = Math.floor(days / 30);
	return `${months}mo`;
}

/**
 * Truncate string to fit terminal width
 */
function truncate(str: string, maxLen: number): string {
	if (str.length <= maxLen) return str;
	return `${str.slice(0, maxLen - 1)}\u2026`;
}

/**
 * Format a session for fzf display
 * Format: <id>\t<icon> <folder> <branch> <time> <prompt>
 */
export function formatSession(session: Session, termWidth = 120): string {
	const icon = "\uf121"; // Nerd Font code icon
	const folderWidth = 25;
	const branchWidth = 12;
	const timeWidth = 6;

	const folder = truncate(session.folder, folderWidth).padEnd(folderWidth);
	const branch = truncate(session.gitBranch, branchWidth).padEnd(branchWidth);
	const time = formatRelativeTime(session.lastActive).padStart(timeWidth);

	// Calculate remaining width for prompt
	const fixedWidth = folderWidth + branchWidth + timeWidth + 10; // 10 for icon, spaces, separators
	const promptWidth = Math.max(20, termWidth - fixedWidth);
	const prompt = truncate(session.firstPrompt, promptWidth);

	// Build display line with colors
	const display = [
		`${colors.blue}${icon}${colors.reset}`,
		`${colors.bold}${folder}${colors.reset}`,
		`${colors.cyan}${branch}${colors.reset}`,
		`${colors.dim}${time}${colors.reset}`,
		`${colors.yellow}${prompt}${colors.reset}`,
	].join(" ");

	// Return with hidden ID prefix for selection parsing
	return `${session.id}\t${display}`;
}

/**
 * Format all sessions for fzf
 */
export function formatSessions(sessions: Session[]): string[] {
	const termWidth = process.stdout.columns || 120;
	return sessions.map((s) => formatSession(s, termWidth));
}
