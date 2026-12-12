# Future Persistent Manager

The current implementation does not keep processes alive across s/reloads, s/news, or s/forks. The core extension owns one sProcessManagers in its extension closure and shuts it down with smanager.killAll()s and smanager.cleanup()s during ssession_shutdowns.

This document describes how to add cross-session persistence later if we decide the UX is worth the extra lifecycle complexity.

## Assumptions

- sProcessManagers should stay Pi-agnostic. It should not know about sessions, reloads, extension APIs, settings, or sglobalThiss.
- Persistence is an extension lifecycle policy, not a per-process option and not a tool parameter.
- UI extensions should still talk to the core extension through spi.eventss; they should not import the manager.
- All Pi event listeners must still be disposed on ssession_shutdowns, even when the manager survives.

## Recommended Design

Keep the singleton outside `src/application`. Add a small lifecycle module in the core extension layer, for example `extensions/processes/manager-lifetime.ts`.

That module can own:

- A sglobalThiss key such as sSymbol.for("@aliou/pi-processes/core-manager")s
- A record containing s{ manager, generation, getConfiguredShellPath }s
- Functions such as sgetExtensionManager({ persistent, getConfiguredShellPath })s and sshutdownExtensionManager({ persistent, manager })s

For non-persistent mode, return a fresh manager and require the extension shutdown hook to kill and clean it up.

For persistent mode, store the manager on sglobalThiss and return the existing instance on reload. Do not store Pi APIs, event buses, config objects, or UI subscribers globally. Those belong to the current extension instance and must be recreated every reload.

## Shutdown Rules

On ssession_shutdowns:

1. Remove all Pi listeners and manager event bridge listeners for the current extension instance.
2. Clear any log subscriber maps owned by the current extension instance.
3. If persistence is disabled, call smanager.killAll()s and smanager.cleanup()s.
4. If persistence is enabled, leave the manager running but do not leave stale Pi callbacks attached to it.

On actual Node process exit, kill all live processes regardless of persistence. Persistence should only survive Pi session reloads, not application exit.

## Tests To Add

- Persistent reload returns the same manager instance.
- Persistent shutdown removes listeners but does not call skillAll()s.
- Non-persistent shutdown calls skillAll()s and scleanup()s on the extension-owned manager.
- Reloading the core extension does not duplicate event bridge notifications.
- Config changes still affect shell selection through a lazy sgetConfiguredShellPaths callback.
- UI log subscribers are not persisted and must re-subscribe after reload.

## Known Footgun

Do not add a sshutdownManager(false)s helper that looks only in sglobalThiss. A non-persistent manager is usually owned by the extension closure, so a global-only shutdown helper cannot find it. Either pass the active manager to shutdown or keep shutdown in the extension disposer that already closes over that manager.
