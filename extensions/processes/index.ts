import { bindProjectConfig } from "@aliou/pi-utils-settings";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { ProcessManager } from "../../src/manager";
import { getPlatform } from "../../src/platform";
import { registerClearCommand } from "./commands/clear";
import { registerKillCommand } from "./commands/kill";
import { registerOverviewCommand } from "./commands/overview";
import { configLoader, drainImportMessages, loadProcessConfig } from "./config";
import { registerCommandHandlers } from "./handlers/commands";
import { registerNotificationDelivery } from "./handlers/notifications";
import { registerRequestHandlers } from "./handlers/requests";
import { registerLogSubscriptions } from "./handlers/subscriptions";
import { registerBackgroundBlocker } from "./hooks/background-blocker";
import { registerCleanupHook } from "./hooks/cleanup";
import { registerEventBridge } from "./hooks/event-bridge";
import { registerStoppedNoticeHook } from "./hooks/stopped-notice";
import { registerProcessMessageRenderers } from "./message-renderer";
import {
  createNotificationRegistry,
  createNotificationService,
} from "./notifications/service";
import { registerProcessSettings } from "./settings";
import { registerProcessTool } from "./tools";

export default async function processesExtension(
  pi: ExtensionAPI,
): Promise<void> {
  await loadProcessConfig();
  bindProjectConfig(pi, configLoader);
  registerMigrationMessageNotifications(pi);
  registerShellNotice(pi);
  const manager = new ProcessManager({
    getConfiguredShellPath: () => configLoader.getConfig().execution.shellPath,
    getConfiguredShellKind: () => configLoader.getConfig().execution.shellKind,
  });
  const notifications = createNotificationRegistry();
  const notificationService = createNotificationService({
    events: pi.events,
    manager,
    registry: notifications,
    getProcess: (id) => manager.get(id),
  });

  const getConfig = () => configLoader.getConfig();

  const openOverlays = new Set<{ dispose: () => void }>();
  const registerOverlay = (overlay: { dispose: () => void }) => {
    openOverlays.add(overlay);
    return () => openOverlays.delete(overlay);
  };

  const disposers = [
    registerEventBridge(pi.events, manager),
    registerRequestHandlers(pi.events, manager, getConfig, (id) =>
      notificationService.getWakeConditions(id),
    ),
    registerCommandHandlers(pi.events, manager, notifications),
    registerLogSubscriptions(pi.events, manager),
    registerNotificationDelivery(pi.events, pi),
  ];

  registerBackgroundBlocker(
    pi,
    () => getConfig().interception.blockBackgroundCommands,
  );

  registerStoppedNoticeHook(pi);

  registerProcessMessageRenderers(pi);
  registerProcessTool(pi, manager, notifications, getConfig().toolExposure);
  registerProcessSettings(pi);
  registerOverviewCommand(pi, { events: pi.events, registerOverlay });
  registerKillCommand(pi);
  registerClearCommand(pi);

  registerCleanupHook(pi, {
    manager,
    notifications,
    notificationService,
    disposers,
    disposeOverlays: () => {
      for (const overlay of [...openOverlays]) overlay.dispose();
      openOverlays.clear();
    },
  });
}

function registerMigrationMessageNotifications(pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => {
    const messages = [
      ...drainImportMessages(),
      ...configLoader.drainMessages(),
    ];
    if (messages.length === 0) return;

    const formattedMessages = messages.map((m) => `- ${m}`);

    const message = `[processes]\n${formattedMessages.join("\n")}`;
    if (ctx.hasUI) {
      ctx.ui.notify(message, "info");
    }
  });
}

/**
 * Tell the user which shell background commands will run through, and warn
 * when discovery fell back to PowerShell so bash-flavoured commands
 * (`VAR=1 npm start`) stop working.
 */
function registerShellNotice(pi: ExtensionAPI): void {
  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;
    const { shellPath, shellKind } = configLoader.getConfig().execution;
    try {
      const shell = getPlatform().resolveShell({
        configuredShellPath: shellPath,
        preference: shellKind,
      });
      if (shell.kind === "bash") return;
      ctx.ui.notify(
        `[processes] Background commands run through ${shell.kind} (${shell.executable}). Bash syntax such as VAR=1 npm start will fail. Install Git for Windows, or set execution.shellKind to pin a shell.`,
        "warning",
      );
    } catch (error) {
      ctx.ui.notify(`[processes] ${(error as Error).message}`, "error");
    }
  });
}
