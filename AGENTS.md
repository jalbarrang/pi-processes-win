# pi-processes

Public Pi package for managing background processes. Exposes multiple Pi extensions.

## Tool and command audience

The `process` tool and all `/ps:*` commands are for **LLM use only**, not for users directly. Users can monitor and control processes via `/ps` and `/ps:logs`, but they should never be the ones starting processes -- that is the agent's job.

During UI tests that require processes to be running, either give the user a prompt to send to the agent (which will start the processes via the `process` tool), or use tmux to drive it programmatically. Never instruct the user to run shell commands manually.

## Platform support

- macOS: supported
- Linux: supported
- Windows: supported natively (Git Bash, PowerShell 7, Windows PowerShell or cmd;
  see `README.md` for shell selection and the force-kill semantics)

## Code rules

- **No comments in code.** `bun run lint` fails on any `//` or `/* */` comment,
  including JSDoc, across `src`, `extensions`, `scripts`, `examples`, `tests` and
  `test` (enforced by `scripts/check-no-comments.ts`). Code must be
  self-documenting: precise names, types that encode intent, small functions.
  Prose belongs in `AGENTS.md`, `README.md`, `docs/` and `skills/`.
- **Lint runs on oxlint** (`.oxlintrc.json`) as a correctness gate.
  `bun run lint` runs `oxlint --deny-warnings` and then the no-comments check, so
  any finding fails the build and the pre-commit hook.
- **Formatting runs on oxfmt** (`.oxfmtrc.json`, 80-column output). `bun run format`
  formats TypeScript and JSON files; it does not lint and does not reorder imports.
- Comments cannot carry suppressions any more, so a rule a file genuinely cannot
  satisfy is disabled per-path in `.oxlintrc.json` `overrides`, never inline.
- Layering: `src/domain/**` imports nothing from Effect, node or pi;
  `src/application/**` imports domain plus Effect; `src/infrastructure/**`
  implements application ports; `src/facade/**` and `extensions/**` adapt to pi;
  UI renderers stay free of Effect.

## Git workflow

- Commit locally. Never push, force-push, or rewrite history unless explicitly asked in the current turn: reporting a finished change is enough, and the user decides when it leaves the machine.
- Before a history rewrite, create a backup with `git bundle create <path> --all`, and verify the result from a fresh clone of the remote rather than from the working repository.
- Never commit generated artifacts. `dist/` is build output, gitignored, and produced at publish time by `prepublishOnly`.
- Rewriting local history does not remove unreachable objects from GitHub. Old commits stay addressable by SHA after a force-push until GitHub collects them, so treating a blob as removed requires deleting and recreating the repository or a support request.
- If `dist` was ever committed, the only reliable cleanup is the sequence: rewrite with `filter-branch --index-filter 'git rm -r --cached --ignore-unmatch dist'`, force-push with lease, then `reflog expire --expire=now --all` and `gc --prune=now` locally.

## Dependencies and scripts

The package requires Pi >=1.4.0. Track the Pi release the package targets: bump the bundled devDependency pins together when retargeting. Keep imported Pi-bundled packages in `peerDependencies` with `"*"` ranges, except `@earendil-works/pi-coding-agent` which requires `">=1.4.0"`, and exact local versions in `devDependencies`: `@earendil-works/pi-ai`, `@earendil-works/pi-coding-agent`, `@earendil-works/pi-tui`, and `typebox`. Run `bun install` after package metadata changes and check Pi package resolution with `bun pm ls | grep '@earendil-works/pi-tui'` and `bun pm ls | grep '@earendil-works/pi-ai'`.

Runtime code is bundled, so `effect` and `@aliou/*` are `devDependencies`: they are build inputs, not installed at runtime.

Scripts live in `package.json`. The non-obvious ones:

- `bun run gen:schema` regenerates `schema.json` from `extensions/processes/config/types.ts`; `bun run check:schema` verifies it. The `--version` flag in both scripts must match `PROCESS_CONFIG_VERSION`, exported by the version-stamp migration in `extensions/processes/config/migrations/` (the loader stamps each migration's declared `version` after a successful run).
- When editing changesets, run `bun run check:changesets` to validate frontmatter, package names, and bump types; the pre-commit hook also runs it.

## Build

`bun run build` bundles the three extensions into `dist/` with `bun build`: Effect is inlined and tree-shaken, while Pi-provided packages (`@earendil-works/*`) and `typebox` stay external. `dist/` is generated and gitignored; `prepublishOnly` rebuilds it, and CI builds it on both runners so the bundle cannot rot.

`bun run check:pack` packs the tarball the way `npm publish` will and asserts its contents: entry bundles plus the bundled skill are present, and no sources, tests, scripts or lockfile leak in. Run it after changing `files` or adding a build input.

The published package ships only `dist/`, `skills`, `schema.json` and the docs. It declares one runtime `dependencies` entry, `koffi`, the FFI behind the Windows job object: it loads a prebuilt native library and therefore cannot be inlined, so `scripts/build.ts` lists it in `external` and `src/infrastructure/job/` resolves it through `createRequire`. Any other runtime import must either be inlined by the build or listed in `external` and added to `peerDependencies` as a package Pi provides. For the same reason a git install needs a local build, so npm is the supported install path.

## Testing

Unit tests, including the domain and supervisor tests, live next to the source as `src/**/*.test.ts` or `extensions/**/*.test.ts` and run with vitest via `bun run test`.

Use unit tests for behavior that can be isolated with mocks: registry state, log storage, output parsing, watch matching, event emission, throttling, kill timeout behavior, command parsing, and other pure or narrowly scoped manager internals. Cover each behavior once at the highest practical existing seam; do not repeat delegate tests at every adapter or assert mocked pass-through calls. Unit tests should stay fast, deterministic, and Pi-independent. Mock child processes, filesystem access, timers, and process-group calls when the test is about manager behavior rather than operating-system behavior.

Regression tests for a specific bug fix live next to the source in their own file (e.g. `widget/setup.test.ts` for `widget/setup.ts`), not in a separate directory — locality keeps the guard visible to anyone editing the module. The full investigation and reproduction rationale belongs in the linked issue/PR and changeset, not the test. Test names should describe the behavior being guarded (`auto-closes after a short-lived process (<125ms throttle window)`), not the bug.

E2E tests run with `bun run test:e2e` and use real temporary directories, real log files, and real child processes without the unit-test mocks. Manager E2Es live in `src/e2e/`, remain Pi-independent, and exercise the `ProcessManager` public API. Pi E2Es live in `extensions/e2e/`: RPC tests drive a real Pi subprocess through JSONL, and TUI tests drive interactive Pi through a pseudo-terminal. Both use the public faux provider from `@earendil-works/pi-ai/providers/faux` with scripted tool calls; they never call a real model.

Manager E2Es use `src/e2e/fixtures.ts`. Each test gets a `cwd` temporary directory that is removed with fixture cleanup. Use `addScript(name)` to copy a fixture script from `src/e2e/scripts/`, and `addFile(name, content?)` to create marker/input files. Pi E2Es use the sandbox and harnesses under `extensions/e2e/fixtures/`, `extensions/e2e/rpc/`, and `extensions/e2e/tui/`. Write commands explicitly in tests, such as `./server.sh`, `bash ./crash-on-file.sh`, or `node ./watcher.mjs`.

Avoid fixed sleeps in both unit and e2e tests. Prefer event-driven helpers that wait for process end, watch matches, output events, or marker-driven script behavior. Use fake timers only for intentional timer behavior in unit tests.

## Documentation

`docs/` holds both living docs (current behavior) and future-design notes (proposed work, prefixed `future-`). When a change to lifecycle, notifications, config, or public behavior lands, update the relevant `docs/` entry (start with `docs/notifications.md` for notification/event flow) and retire the matching future-design note by folding its landed behavior into a living doc.

When adding a doc, name it for its subject (`docs/notifications.md`, not `docs/new-foo.md`) and add it to `docs/README.md`. Anchor call-stack nodes to real symbols and plain repo paths, never line numbers.

## Rendering conventions

Build TUI output with `Container` + `addChild`. Do not join strings and pass them to `Text`.

- Render functions must be pure. Do not mutate `this.children` inside `render()`.
- Use a class extending `Container` (or implementing `Component`) for reused UI pieces.
- Use inline `Container` composition for one-off render trees.

### Untrusted text

Process output, names, commands, and cwd are untrusted display text. Never interpolate them into a rendered string raw.

- Log lines: `renderLogLine` from `extensions/shared/log-line.ts`.
- Bounded labels: `truncateForDisplay` from `extensions/shared/display-text.ts`.
- Everything else: `sanitizeForDisplay`.
- Truncate with `truncateToWidth` from `extensions/shared/truncate.ts`, never the one from `@earendil-works/pi-tui`. Pi's version injects `ESC[0m` and mis-parses non-SGR escape sequences.

## Builder pattern for UI helpers

UI helper functions return a `Component`; they never mutate a passed-in container.

- Name them `buildXxx(...)`, not `addXxx(container, ...)`.
- The caller adds the result: `container.addChild(buildXxx(...))`.

## Core layer boundaries

`src/` manages process state. It has no opinions about display.

- `ProcessManager` / `ProcessRegistry` return insertion order. No sorting, filtering, or formatting.
- Process IDs are opaque strings. Do not assume they are numerical or monotonically increasing.
- Display concerns (sorting, truncation, color) belong in the tool/UI layer only.

## Disk usage

Process output is stored twice on disk: once in the per-stream file (`stdout.log` / `stderr.log`) and again in `combined.log`. Each file is capped at 64 MB (`MAX_LOG_FILE_BYTES`) via truncate-and-restart, so budget ~128 MB per process for a stdout-only process and ~192 MB for one using both streams. The log directory is created lazily on first process start, so sessions that never start a process leave no temp directory behind.
