.PHONY: install uninstall build clean dev test

PREFIX ?= /usr/local
BINDIR ?= $(PREFIX)/bin

# Build the project
build:
	pnpm install
	pnpm build

# Install globally
install: build
	pnpm link --global

# Uninstall
uninstall:
	pnpm unlink --global csession || true

# Development mode
dev:
	pnpm dev

# Run tests
test:
	pnpm test

# Clean build artifacts
clean:
	rm -rf dist node_modules
