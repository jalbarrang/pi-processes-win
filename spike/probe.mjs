// Windows process-control spike for a pi-processes port.
// Validates: shell discovery, detached+hidden spawn, liveness probe, tree kill,
// orphan behaviour, exit-code semantics, encoding, CRLF, and ConPTY Ctrl+C.
import { spawn, execFile } from "node:child_process";
import { existsSync } from "node:fs";
import net from "node:net";
import { fileURLToPath } from "node:url";
import path from "node:path";
import os from "node:os";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, "fixture-server.mjs");
const results = [];

function check(id, ok, detail) {
  results.push({ id, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${detail}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(file, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      { windowsHide: true, timeout: 20000, ...opts },
      (err, stdout, stderr) =>
        resolve({ code: err?.code ?? 0, stdout: String(stdout), stderr: String(stderr) }),
    );
  });
}

function where(cmd) {
  return new Promise((resolve) => {
    execFile(`where.exe`, [cmd], { windowsHide: true }, (err, stdout) => {
      if (err) return resolve(null);
      const first = String(stdout).split(/\r?\n/).find(Boolean);
      resolve(first ? first.trim() : null);
    });
  });
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}

async function portOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: "127.0.0.1" });
    const done = (v) => {
      sock.destroy();
      resolve(v);
    };
    sock.setTimeout(500, () => done(false));
    sock.once("connect", () => done(true));
    sock.once("error", () => done(false));
  });
}

const PS = "C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";

async function descendants(rootPid) {
  const script = [
    `$procs = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId`,
    `function Get-Kids($p) {`,
    `  $c = $procs | Where-Object { $_.ParentProcessId -eq $p }`,
    `  foreach ($k in $c) { [int]$k.ProcessId; [int[]](Get-Kids $k.ProcessId) }`,
    `}`,
    `@(Get-Kids ${rootPid}) -join ','`,
  ].join("; ");
  const { stdout } = await run(PS, ["-NoProfile", "-NonInteractive", "-Command", script]);
  return stdout
    .trim()
    .split(",")
    .map((s) => Number.parseInt(s.trim(), 10))
    .filter((n) => Number.isInteger(n) && n > 0);
}

async function mainWindowHandle(pid) {
  const { stdout } = await run(PS, [
    "-NoProfile",
    "-NonInteractive",
    "-Command",
    `[int](Get-Process -Id ${pid} -ErrorAction SilentlyContinue).MainWindowHandle`,
  ]);
  return Number.parseInt(stdout.trim(), 10) || 0;
}

async function taskkill(pid, { tree = true, force = true } = {}) {
  const args = ["/PID", String(pid)];
  if (tree) args.push("/T");
  if (force) args.push("/F");
  const started = Date.now();
  const { code, stderr } = await run("taskkill.exe", args);
  return { code, ms: Date.now() - started, stderr: stderr.trim() };
}

async function waitForReady(child, timeoutMs = 15000) {
  let buf = "";
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ready line; got: ${buf}`)), timeoutMs);
    const onData = (chunk) => {
      buf += chunk.toString("utf8");
      const line = buf.split(/\r?\n/).find((l) => l.startsWith("ready "));
      if (!line) return;
      clearTimeout(timer);
      child.stdout.off("data", onData);
      const kv = Object.fromEntries(
        line.split(/\s+/).slice(1).map((p) => p.split("=")),
      );
      resolve({ line, pid: Number(kv.pid), ppid: Number(kv.ppid), grandchild: Number(kv.grandchild), port: Number(kv.port) });
    };
    child.stdout.on("data", onData);
    child.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
  });
}

// ---------------------------------------------------------------- discovery
async function testDiscovery() {
  const found = {
    pwsh: await where("pwsh"),
    powershell51: existsSync(PS) ? PS : null,
    bashOnPath: await where("bash"),
    gitBash: existsSync("C:\\Program Files\\Git\\bin\\bash.exe")
      ? "C:\\Program Files\\Git\\bin\\bash.exe"
      : null,
    cmd: await where("cmd"),
  };
  check(
    "shell-discovery",
    Boolean(found.gitBash && found.pwsh),
    `bash-on-PATH=${found.bashOnPath} git-bash=${found.gitBash} pwsh=${found.pwsh} ps5.1=${found.powershell51}`,
  );
  const wslShadow = found.bashOnPath?.toLowerCase().includes("system32");
  check(
    "bash-on-PATH-is-not-wsl",
    !wslShadow,
    wslShadow
      ? `warn: 'bash' resolves to ${found.bashOnPath} (legacy WSL launcher), not Git Bash -> must resolve Git Bash by absolute path`
      : `'bash' -> ${found.bashOnPath}`,
  );
  return found;
}

// ------------------------------------------- detached spawn + tree kill
async function testSpawnAndTreeKill(shells) {
  const child = spawn(shells.gitBash, ["-lc", `"${process.execPath}" "${FIXTURE}"`], {
    cwd: HERE,
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
    windowsHide: true,
    env: { ...process.env, MSYS_NO_PATHCONV: "1" },
  });

  let ready;
  try {
    ready = await waitForReady(child);
    check("detached-spawn", child.pid > 0 && pidAlive(child.pid), `bash pid=${child.pid} alive=${pidAlive(child.pid)}`);
    check(
      "no-console-window",
      (await mainWindowHandle(child.pid)) === 0,
      `MainWindowHandle=${await mainWindowHandle(child.pid)} (0 = hidden)`,
    );
    check("file-backed-ready-line", Boolean(ready.port), ready.line);

    const kids = await descendants(child.pid);
    check(
      "descendants-discoverable",
      kids.includes(ready.pid) && kids.includes(ready.grandchild),
      `children-of-${child.pid}=[${kids.join(",")}] expected to include ${ready.pid} and ${ready.grandchild}`,
    );

    const soft = await taskkill(child.pid, { tree: false, force: false });
    await sleep(1200);
    check(
      "taskkill-without-force-is-useless",
      pidAlive(child.pid),
      `taskkill /PID (no /F) exit=${soft.code} -> still alive=${pidAlive(child.pid)} (WM_CLOSE ignored by console apps)`,
    );

    const killed = await taskkill(child.pid);
    const gone = await waitFor(async () => !pidAlive(child.pid), 5000);
    const grandchildGone = await waitFor(async () => !pidAlive(ready.grandchild), 5000);
    const closed = await waitFor(async () => !(await portOpen(ready.port)), 5000);
    check("tree-kill-force", gone && grandchildGone && closed, `taskkill /T /F took ${killed.ms}ms; shell-gone=${gone} grandchild-gone=${grandchildGone} port-closed=${closed}`);
  } finally {
    if (ready && pidAlive(ready.grandchild)) await taskkill(ready.grandchild);
    if (pidAlive(child.pid)) await taskkill(child.pid);
    child.kill();
  }
}

// ------------------------------------------------------------ orphan case
async function testOrphanAfterShellExit(shells) {
  const child = spawn(
    shells.gitBash,
    ["-c", `"${process.execPath}" "${FIXTURE}" & echo started`],
    { cwd: HERE, stdio: ["pipe", "pipe", "pipe"], detached: true, windowsHide: true },
  );

  let ready;
  try {
    ready = await waitForReady(child);
    const shellGone = await waitFor(async () => !pidAlive(child.pid), 8000);
    const orphanAlive = pidAlive(ready.pid);
    const stillListening = await portOpen(ready.port);
    check(
      "orphan-survives-shell-exit",
      shellGone && orphanAlive && stillListening,
      `shell=${child.pid} gone=${shellGone}, server=${ready.pid} alive=${orphanAlive}, port ${ready.port} listening=${stillListening}`,
    );

    const viaDeadShell = await taskkill(child.pid);
    check(
      "tree-kill-cannot-target-dead-shell",
      viaDeadShell.code !== 0,
      `taskkill /T /F ${child.pid} -> exit=${viaDeadShell.code} ${viaDeadShell.stderr} (orphans unreachable; must kill by live pid)`,
    );
  } finally {
    if (ready) await taskkill(ready.pid);
  }
}

// -------------------------------------------------------------- encoding
async function decodeProbe(shell, args, encoding) {
  return new Promise((resolve) => {
    const child = spawn(shell, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const chunks = [];
    child.stdout.on("data", (c) => chunks.push(c));
    child.on("close", () => {
      const buf = Buffer.concat(chunks);
      resolve({ raw: buf, text: buf.toString(encoding) });
    });
  });
}

async function testEncoding(shells) {
  const probe = `"héllo ✓ 日本語"`;
  const pwsh = await decodeProbe(
    shells.pwsh,
    ["-NoProfile", "-NonInteractive", "-Command", probe],
    "utf8",
  );
  check("pwsh7-emits-utf8", pwsh.text.includes("héllo ✓ 日本語"), `bytes=${[...pwsh.raw].slice(0, 24).join(" ")} text=${JSON.stringify(pwsh.text.trim())}`);

  const ps51 = await decodeProbe(
    shells.powershell51,
    ["-NoProfile", "-NonInteractive", "-Command", probe],
    "utf8",
  );
  const looksMojibake = !ps51.text.includes("日本語");
  check(
    "powershell51-emits-oem-codepage",
    looksMojibake,
    `utf8-decoded=${JSON.stringify(ps51.text.trim())} -> ${looksMojibake ? "mojibake confirmed, needs chcp/OutputEncoding fix" : "already utf8"}`,
  );
}

// ------------------------------------------------------------------ CRLF
async function testCrlf() {
  const out = await new Promise((resolve) => {
    const child = spawn(process.execPath, ["-e", `process.stdout.write("a\\r\\nb\\rc\\r\\n")`], {
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const chunks = [];
    child.stdout.on("data", (c) => chunks.push(c));
    child.on("close", () => resolve(Buffer.concat(chunks)));
  });
  const naive = out.toString("utf8").split("\n");
  check(
    "crlf-needs-explicit-handling",
    naive[0] === "a\r" && naive[1] === "b\rc\r",
    `raw=${JSON.stringify(out.toString("utf8"))} naive-split-lines=${JSON.stringify(naive)}`,
  );
}

// -------------------------------------------------- exit code semantics
async function testExitCodes() {
  const idle = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], {
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
    windowsHide: true,
  });
  const exit = new Promise((resolve) => idle.once("exit", (code, signal) => resolve({ code, signal })));
  await sleep(200);
  const aliveBefore = pidAlive(idle.pid);
  idle.kill("SIGTERM");
  const { code, signal } = await exit;
  check(
    "sigterm-is-hard-kill",
    aliveBefore && signal === null,
    `child.kill('SIGTERM') -> code=${code} signal=${signal} (no signal semantics; always TerminateProcess)`,
  );
}

// -------------------------------------------------------- ConPTY Ctrl+C
async function testConpty(shells) {
  let pty;
  try {
    pty = await import("node-pty");
  } catch (err) {
    check("conpty-available", false, `node-pty failed to load: ${err.message}`);
    return;
  }

  const term = pty.spawn(shells.pwsh, ["-NoLogo", "-NoProfile"], {
    name: "xterm-256color",
    cols: 100,
    rows: 30,
    cwd: HERE,
    env: process.env,
  });

  let buf = "";
  let exited = null;
  term.onData((d) => {
    buf += d;
  });
  const done = new Promise((resolve) => {
    term.onExit((e) => {
      exited = e;
      resolve(e);
    });
  });

  term.write('Write-Output "PTY-OK"\r');
  await waitFor(() => buf.includes("PTY-OK"), 8000);
  const echoed = buf.includes("PTY-OK");
  check("conpty-echo", echoed, `pwsh pid=${term.pid} echoed=${echoed} ansi=${/\u001b\[/.test(buf)}`);

  term.write("\x03");
  const exitEvent = await Promise.race([done, sleep(5000).then(() => null)]);
  check(
    "conpty-ctrl-c-graceful",
    Boolean(exitEvent),
    exitEvent
      ? `Ctrl+C exited pty: exitCode=${exitEvent.exitCode} signal=${exitEvent.signal} (code 3221225786 == 0xC000013A STATUS_CONTROL_C_EXIT)`
      : "Ctrl+C did not terminate pwsh (interactive prompt likely caught it; retry with a running child)",
  );
  if (!exitEvent) term.kill();
}

async function waitFor(fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(100);
  }
  return false;
}

// -------------------------------------------------------------------- main
const t0 = Date.now();
console.log(`node ${process.version} · ${os.type()} ${os.release()}\n`);
const shells = await testDiscovery();
await testSpawnAndTreeKill(shells);
await testOrphanAfterShellExit(shells);
await testEncoding(shells);
await testCrlf();
await testExitCodes();
await testConpty(shells);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed in ${Date.now() - t0}ms`);
if (failed.length) console.log(`failed: ${failed.map((f) => f.id).join(", ")}`);
