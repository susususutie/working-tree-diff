# AGENTS.md

## Project Overview

VS Code extension ("Working Tree Diff") — compares the Git working tree against a selected ref or commit, showing results in the SCM panel. Single-file extension: all logic lives in `src/extension.ts`.

## Commands

| Task | Command |
|------|---------|
| Type-check / compile | `pnpm run compile` |
| Lint | `pnpm run lint` |
| Package .vsix | `pnpm run package` |

There are no real tests — `pnpm run test` just runs `compile`. Always run `pnpm run lint` and `pnpm run compile` after changes.

## Architecture

- Entry point: `src/extension.ts` — exports `activate` / `deactivate`
- `ChangedFilesProvider` — TreeDataProvider for the SCM view
- `DiffContentProvider` — TextDocumentContentProvider for the custom `working-tree-diff` URI scheme
- Git operations use `child_process.execFile('git', ...)` directly (no library)
- View modes: `list` (flat) and `tree` (directory-grouped), toggled via VS Code context key `workingTreeDiff.viewMode`

## Conventions

- pnpm as package manager (`packageManager: pnpm@10.23.0`)
- TypeScript strict mode, CommonJS output, ES2022 target
- ESLint with `@typescript-eslint/recommended`
- Output directory: `dist/` (gitignored)
- Never commit `dist/`, `node_modules/`, `.pnpm-store/`, or `*.vsix`
