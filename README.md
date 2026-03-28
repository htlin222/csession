# csession

[![Stars](https://img.shields.io/github/stars/htlin222/csession?style=flat)](https://github.com/htlin222/csession/stargazers)
[![Last Commit](https://img.shields.io/github/last-commit/htlin222/csession)](https://github.com/htlin222/csession/commits/main)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Fast TUI to browse and resume Claude Code sessions using fzf.

## Features

- Quickly browse all your Claude Code sessions with fzf
- Preview session details including directory, model, and recent messages
- Resume any session with a single keystroke
- Session caching for instant startup
- Filters sessions from the last 24 hours by default

## Requirements

- Node.js 18+
- [fzf](https://github.com/junegunn/fzf) - fuzzy finder
- [Claude Code](https://claude.ai/claude-code) - Anthropic's CLI

## Installation

### Using Make (recommended)

```bash
git clone https://github.com/htlin/csession.git
cd csession
make install
```

### Manual installation

```bash
pnpm install
pnpm build
pnpm link --global
```

## Usage

```bash
csession
```

This opens an fzf interface showing your Claude Code sessions. Use:

- Arrow keys or `j`/`k` to navigate
- `Enter` to resume the selected session
- `Esc` or `Ctrl-C` to cancel

## How it works

1. Scans `~/.claude/transcripts/` for session files
2. Parses session metadata (directory, model, messages)
3. Displays sessions in fzf with preview
4. Runs `claude --continue` in the session's original directory

## Development

```bash
pnpm install
pnpm dev          # Run in development mode
pnpm test         # Run tests
pnpm test:watch   # Run tests in watch mode
pnpm build        # Build for production
```

## License

MIT
