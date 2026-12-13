---
"@jalbarrang/pi-processes": patch
---

`start` and `kill` no longer return a process that has ended but still reads `running` or `terminating`. They now wait until the exit is fully recorded, so the returned status is `exited` or `killed`.
