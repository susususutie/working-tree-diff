# AGENTS.md

## Project Overview

VS Code extension ("Working Tree Diff") — compares the Git working tree against a selected ref or commit, showing results in the SCM panel. Single-file extension: all logic lives in `src/extension.ts`.

## Commands

| Task | Command |
|------|---------|
| Type-check / compile | `corepack pnpm run compile` |
| Lint | `corepack pnpm run lint` |
| Package .vsix | `corepack pnpm run package` |

Always run `corepack pnpm run lint` and `corepack pnpm run compile` after changes.

When changing the extension version in `package.json`, update `CHANGELOG.md` in
the same change and record what changed compared with the previous version.

Use Chinese for commit messages in this repository.

## Architecture

- Entry point: `src/extension.ts` — exports `activate` / `deactivate`
- `ChangedFilesProvider` — TreeDataProvider for the SCM view
- `DiffContentProvider` — TextDocumentContentProvider for the custom `working-tree-diff` URI scheme
- Git operations use `child_process.execFile('git', ...)` directly (no library)
- View modes: `list` (flat) and `tree` (directory-grouped), toggled via VS Code context key `workingTreeDiff.viewMode`

## Conventions

- pnpm as package manager, always invoke via `corepack pnpm` to pin the version from `packageManager` field
- TypeScript strict mode, CommonJS output, ES2022 target
- ESLint flat config with `@typescript-eslint/recommended`
- Output directory: `dist/` (gitignored)
- Never commit `dist/`, `node_modules/`, `.pnpm-store/`, or `*.vsix`
