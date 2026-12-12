// Which handle keeps the process alive after a ConPTY session ends?
import { execFile } from "node:child_process";

const pty = await import("node-pty");
const PWSH = "pwsh.exe";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function taskkill(pid) {
  return new Promise((resolve) =>
    execFile("taskkill.exe", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }, () => resolve()),
  );
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

const resources = () => process.getActiveResourcesInfo().join(", ");

async function scenario(label, teardown) {
  const term = pty.spawn(PWSH, ["-NoLogo", "-NoProfile"], {
    name: "xterm-256color",
    cols: 80,
    rows: 24,
    cwd: process.cwd(),
    env: process.env,
  });
  let exitEvent = null;
  term.onExit((e) => (exitEvent = e));
  await sleep(1200);
  await teardown(term);
  await sleep(1500);
  console.log(
    `${label}\n  exitEvent=${exitEvent ? JSON.stringify(exitEvent) : "none"} ptyPidAlive=${alive(term.pid)}\n  resources=[${resources()}]\n  refs(source)=${term.constructor?.name}\n`,
  );
  return term;
}

// 1. clean exit from inside the shell
rank: {
  const t1 = await scenario("clean exit (user types exit)", async (term) => {
    term.write("exit\r");
    await sleep(1200);
  });

  // 2. external taskkill (what taskkill /T /F does to the pty host)
  const t2 = await scenario("external taskkill on pty pid", async (term) => {
    await taskkill(term.pid);
    await sleep(500);
  });

  // 3. explicit kill() from JS
  const t3 = await scenario("term.kill()", async (term) => {
    term.kill();
    await sleep(500);
  });

  // 4. dispose after kill
  const t4 = await scenario("term.kill() + dispose()", async (term) => {
    term.kill();
    await sleep(300);
    if (typeof term.dispose === "function") term.dispose();
    await sleep(300);
  });

  void t1;
  void t2;
  void t3;
  void t4;
}

console.log("done; natural exit will show whether anything leaks");
