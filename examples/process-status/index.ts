import type { EventBus, ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { buildReports, GROUP_ID } from "./records";
import { ProgramStatusWriter } from "./reporter";
import type { ManagedProcess } from "./types";

const CHANGED_CHANNEL = "processes:changed";
const LIST_CHANNEL = "processes:request:list";
const SYNC_THROTTLE_MS = 125;

export default function processesStatusExtension(pi: ExtensionAPI): void {
  const writer = new ProgramStatusWriter(writeSequence);
  let pendingSync: NodeJS.Timeout | null = null;

  let enabled = false;

  const sync = () => {
    if (!enabled) return;
    const processes = requestProcessList(pi.events);
    const reports = buildReports(processes);
    if (reports.length === 0) {
      writer.clear(GROUP_ID);
      return;
    }
    writer.update(reports);
  };

  const scheduleSync = () => {
    if (pendingSync) return;
    pendingSync = setTimeout(() => {
      pendingSync = null;
      sync();
    }, SYNC_THROTTLE_MS);
  };

  const stopListening = pi.events.on(CHANGED_CHANNEL, scheduleSync);

  pi.on("session_start", (_event, ctx) => {
    enabled = ctx.mode === "tui";
    sync();
  });

  pi.on("session_shutdown", () => {
    if (pendingSync) {
      clearTimeout(pendingSync);
      pendingSync = null;
    }
    stopListening();

    writer.clear(GROUP_ID);
    writer.reset();
  });
}

function requestProcessList(events: EventBus): ManagedProcess[] {
  let processes: ManagedProcess[] = [];
  events.emit(LIST_CHANNEL, {
    reply: (result: ManagedProcess[]) => {
      processes = result;
    },
  });
  return processes;
}

function writeSequence(sequence: string): void {
  if (!process.stdout.isTTY) return;
  if (process.env.PI_PROGRAM_STATUS === "0") return;
  process.stdout.write(sequence);
}
