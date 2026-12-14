---
"@jalbarrang/pi-processes": patch
---

`ProcessManager` now exposes `Symbol.asyncDispose` instead of `Symbol.dispose`, so `await using manager = new ProcessManager()` waits for `killAll` and the runtime teardown to finish. The synchronous dispose returned before cleanup completed, which let detached children outlive the scope when the host process exited first.
