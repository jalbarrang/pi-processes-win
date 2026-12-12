# Windows spike findings

Measured on Windows 11 (10.0.26200), Node 26.5.0, Git Bash at
`C:\Program Files\Git\bin\bash.exe`, pwsh 7.7.1, Windows PowerShell 5.1.
Scripts: `probe.mjs`, `probe2.mjs`, `probe3.mjs`, `fixture-server.mjs`.

Run them with `node spike/probe.mjs` from a checkout with `node-pty` installed.

## Results that drove the port

| Check | Result | Consequence |
|---|---|---|
| `where bash` | `C:\Windows\System32\bash.exe` (legacy WSL launcher) | Never resolve `bash` from `PATH`; pin Git Bash by absolute path |
| `spawn(..., detached: true, windowsHide: true)` | alive, `MainWindowHandle = 0` | Hidden background processes work; `windowsHide` is mandatory |
| `taskkill /PID <n> /T /F` | 127 ms; shell, grandchild and listening port all gone | This is the tree-kill primitive |
| `taskkill /PID <n>` (no `/F`) | exit 1, process still alive | There is no soft kill; WM_CLOSE is ignored by console apps |
| shell exits with a backgrounded child | child alive, port still listening, `taskkill /T` on the dead pid returns 128 | Orphans are unreachable through `taskkill`; walk PPIDs instead |
| PPID walk from a dead root, then `taskkill /F` each | tree gone, port closed | `sweepDescendants()` in `src/infrastructure/kill/index.ts` |
| `child.kill("SIGTERM")` on a child with a SIGTERM handler | exited in 6 ms, handler never ran, Node still reported `signal=SIGTERM` | Node synthesizes signals on Windows; never treat them as delivery |
| `0x03` written to a piped stdin | ignored, process survived | Ctrl+C cannot be emulated over a pipe |
| pwsh 7 and PowerShell 5.1, UTF-8 literal on a pipe | both emitted OEM code page (`é` → 0x82, `日本語` → `???`) | Must prepend `[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)` |
| same, with the bootstrap | `héllo ✓ 日本語` round-trips | Encoding fix is sufficient |
| ConPTY (`node-pty@1.2.0-beta.19`) | loads on Node 26 with prebuilt `conpty.node`/`conpty.dll`, no MSVC | PTY mode is feasible |
| Ctrl+C inside ConPTY with a child running | child interrupted, shell survives, `exitCode = -1073741510` (`0xC000013A`) | Only route to graceful interruption |
| Killing a ConPTY session | each session leaks a `PipeWrap` + `MessagePort`; `term.kill()` and `dispose()` do not release them | PTY mode needs bounded sessions and explicit teardown |

## Already handled upstream

- **CRLF**: `src/application/output.ts` strips `0x0d` before `0x0a`, and
  `readTailLines` does the same. No port change was needed.
- Bare `\r` progress output (npm/vite) collapses into one logical line until a
  newline arrives; same as on POSIX, bounded by `MAX_PENDING_LINE_BYTES`.

## Follow-ups

1. **Job Object** via `koffi` (prebuilt FFI, no compiler): assign each child to a
   job with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE` so orphans cannot outlive the
   root and pi exiting cleans up everything.
2. **ConPTY mode** (`pty: true`) for `process write` + Ctrl+C, with a hard cap on
   concurrent sessions because of the handle leak above.
3. **Port ownership check** before reporting a kill as successful
   (`netstat -ano` / connect probe) so "stopped" means the port is free.
