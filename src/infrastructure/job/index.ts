import { createRequire } from "node:module";

const KILL_ON_JOB_CLOSE = 0x2000;
const EXTENDED_LIMIT_INFORMATION = 9;
const LIMIT_INFORMATION_BYTES = 144;
const LIMIT_FLAGS_OFFSET = 16;
const SET_QUOTA = 0x0100;
const TERMINATE = 0x0001;

interface NativeLibrary {
  func(
    name: string,
    result: string,
    args: readonly string[],
  ): (...args: readonly unknown[]) => unknown;
}

export interface SessionJob {
  assign(pid: number): boolean;
}

function buildJob(): SessionJob | null {
  if (process.platform !== "win32") return null;

  try {
    const require = createRequire(import.meta.url);
    const library = (
      require("koffi") as { load(path: string): NativeLibrary }
    ).load("kernel32.dll");

    const createJobObject = library.func("CreateJobObjectW", "void *", [
      "void *",
      "str16",
    ]);
    const setInformationJobObject = library.func(
      "SetInformationJobObject",
      "bool",
      ["void *", "int", "void *", "uint32"],
    );
    const assignProcessToJobObject = library.func(
      "AssignProcessToJobObject",
      "bool",
      ["void *", "void *"],
    );
    const openProcess = library.func("OpenProcess", "void *", [
      "uint32",
      "bool",
      "uint32",
    ]);
    const closeHandle = library.func("CloseHandle", "bool", ["void *"]);

    const job = createJobObject(null, null);
    if (!job) return null;

    const limits = Buffer.alloc(LIMIT_INFORMATION_BYTES);
    limits.writeUInt32LE(KILL_ON_JOB_CLOSE, LIMIT_FLAGS_OFFSET);

    const configured = Boolean(
      setInformationJobObject(
        job,
        EXTENDED_LIMIT_INFORMATION,
        limits,
        LIMIT_INFORMATION_BYTES,
      ),
    );
    if (!configured) {
      closeHandle(job);
      return null;
    }

    return {
      assign: (pid: number) => {
        const target = openProcess(SET_QUOTA | TERMINATE, false, pid);
        if (!target) return false;
        try {
          return Boolean(assignProcessToJobObject(job, target));
        } finally {
          closeHandle(target);
        }
      },
    };
  } catch {
    return null;
  }
}

let sessionJob: SessionJob | null | undefined;

function job(): SessionJob | null {
  if (sessionJob === undefined) sessionJob = buildJob();
  return sessionJob;
}

export function assignToSessionJob(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  return job()?.assign(pid) ?? false;
}
