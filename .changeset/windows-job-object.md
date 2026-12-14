---
"@jalbarrang/pi-processes": patch
---

On Windows, managed processes now join a job object created with `JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE`, so the whole tree is terminated when the owning process exits, including when it is killed without running its shutdown hook. The job uses `koffi`, which is now the package's only runtime dependency.
