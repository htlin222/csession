export interface Session {
	id: string; // UUID from filename
	folder: string; // Decoded path (~/dotfiles)
	gitBranch: string; // From session metadata
	lastActive: number; // File mtime (epoch)
	firstPrompt: string; // First user message
	cwd: string; // Original working directory
}

export interface Cache {
	version: 1;
	lastScan: number;
	sessions: Session[];
}

export interface FileInfo {
	path: string;
	mtime: number;
}
