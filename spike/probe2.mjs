// Follow-up probe: encoding fix, real SIGTERM semantics, PTY Ctrl+C on a child,
// orphan cleanup by live pid.
import { spawn, execFile } from "node:child_process";
import { existsSync, writeFileSync, rmSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import os from "node:os";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURE = path.join(HERE, "fixture-server.mjs");
const GIT_BASH = "C:\\Program Files\\Git\\bin\\bash.exe";
const PWSH = "pwsh.exe";
const PS51 = "C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0\\powershell.exe";
const UTF8_PREFIX =
  "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); $OutputEncoding=[Text.UTF8Encoding]::new($false); ";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
function check(id, ok, detail) {
  results.push({ id, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${id}  ${detail}`);
}

function run(file, args, opts = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 20000, ...opts }, (err, stdout, stderr) =>
      resolve({ code: err?.code ?? 0, stdout: String(stdout), stderr: String(stderr) }),
    );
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

async function waitFor(fn, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(100);
  }
  return false;
}

async function taskkill(pid, { tree = true, force = true } = {}) {
  const args = ["/PID", String(pid)];
  if (tree) args.push("/T");
  if (force) args.push("/F");
  return run("taskkill.exe", args);
}

function captureStdinless(file, args) {
  return new Promise((resolve) => {
    const child = spawn(file, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    const out = [];
    const err = [];
    child.stdout.on("data", (c) => out.push(c));
    child.stderr.on("data", (c) => err.push(c));
    child.on("close", () =>
      resolve({ raw: Buffer.concat(out), text: Buffer.concat(out).toString("utf8"), err: Buffer.concat(err).toString("utf8") }),
    );
  });
}

// --------------------------------------------------------------- encoding
async function testEncoding() {
  const literal = '"h\u00e9llo \u2713 \u65e5\u672c\u8a9e"';
  const isUtf8 = (buf) => buf.includes(Buffer.from("h\u00e9llo", "utf8").subarray(1, 4)) || buf.toString("utf8").includes("h\u00e9llo \u2713");

  for (const [label, shell] of [["pwsh7", PWSH], ["powershell51", PS51]]) {
    const plain = await captureStdinless(shell, ["-NoProfile", "-NonInteractive", "-Command", literal]);
    const fixed = await captureStdinless(shell, ["-NoProfile", "-NonInteractive", "-Command", UTF8_PREFIX + literal]);
    check(
      `encoding-${label}`,
      isUtf8(fixed.raw) && !isUtf8(plain.raw),
      `default=${JSON.stringify(plain.text.trim())} (utf8=${isUtf8(plain.raw)})  with-UTF8-injection=${JSON.stringify(fixed.text.trim())} (utf8=${isUtf8(fixed.raw)})`,
    );
  }
}

// --------------------------------------------------------- SIGTERM truth
async function testSigtermSemantics() {
  const marker = path.join(HERE, `sigterm-marker-${Date.now()}.txt`);
  rmSync(marker, { force: true });
  const script = `
    process.on('SIGTERM', () => { require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'handled'); process.exit(0); });
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ["-e", script], {
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
    windowsHide: true,
  });
  const exited = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));
  await sleep(500);
  const t0 = Date.now();
  child.kill("SIGTERM");
  const ev = await exited;
  const ms = Date.now() - t0;
  check(
    "sigterm-handler-never-runs",
    !existsSync(marker) && ms < 1000,
    `handler written=${existsSync(marker)} exit after ${ms}ms code=${ev.code} signal=${ev.signal} -> TerminateProcess, no cleanup code executed`,
  );
  rmSync(marker, { force: true });
}

// ------------------------------------------- PTY Ctrl+C on a child process
async function testPtyCtrlC() {
  const pty = await import("node-pty");
  const term = pty.spawn(PWSH, ["-NoLogo", "-NoProfile"], {
    name: "xterm-256color",
    cols: 100,
    rows: 30,
    cwd: HERE,
    env: process.env,
  });

  let buf = "";
  term.onData((d) => (buf += d));
  let exitEvent = null;
  term.onExit((e) => (exitEvent = e));

  // Start a long-lived child inside the pty (stand-in for `npm run dev`).
  const childPidFile = path.join(HERE, `pty-child-${Date.now()}.txt`);
  rmSync(childPidFile, { force: true });
  const oneLiner = [
    `\\$env:CHILD=1;`,
    `node -e "require('fs').writeFileSync('${childPidFile.replace(/\\/g, "/")}', String(process.pid)); setInterval(()=>{},1000)"`,
  ].join(" ");
  term.write(oneLiner + "\r");

  const started = await waitFor(() => existsSync(childPidFile), 10000);
  const childPid = started ? Number.parseInt((await import("node:fs")).readFileSync(childPidFile, "utf8"), 10) : 0;
  check("pty-child-started", started && pidAlive(childPid), `child pid=${childPid} alive=${pidAlive(childPid)}`);

  term.write("\x03");
  const childDied = await waitFor(() => !pidAlive(childPid), 6000);
  await sleep(400);
  check(
    "pty-ctrl-c-interrupts-child",
    childDied && !exitEvent,
    `child alive=${pidAlive(childPid)} (died=${childDied}); pty shell still alive=${!exitEvent}`,
  );

  // Now hard-kill the tree from outside: taskkill /T /F on the pty's pwsh pid.
  const t0 = Date.now();
  const res = await taskkill(term.pid);
  const shellGone = await waitFor(() => !pidAlive(term.pid), 6000);
  check(
    "pty-tree-kill-fallback",
    shellGone,
    `taskkill /T /F ${term.pid} exit=${res.code} in ${Date.now() - t0}ms; shell gone=${shellGone}`,
  );
  if (!shellGone) term.kill();
  rmSync(childPidFile, { force: true });
}

// ------------------------------- piped child cannot be interrupted softly
async function testPipedNoSoftKill() {
  const marker = path.join(HERE, `piped-mark-${Date.now()}.txt`);
  rmSync(marker, { force: true });
  const script = `
    process.on('SIGINT', () => { require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'handled'); });
    process.stdin.resume();
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ["-e", script], {
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
    windowsHide: true,
  });
  const exited = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));
  await sleep(500);
  // Emulating Ctrl+C over a pipe: no console event is generated, so either
  // process.kill hard-kills, or writing 0x03 is just a byte of stdin.
  child.stdin.write("\x03");
  await sleep(800);
  const survivedByte = pidAlive(child.pid);
  child.kill("SIGINT");
  const ev = await exited;
  check(
    "piped-needs-pty-for-ctrl-c",
    survivedByte && !existsSync(marker),
    `0x03 on stdin -> survived=${survivedByte}; SIGINT -> handler ran=${existsSync(marker)} signal=${ev.signal} (hard kill)`,
  );
  rmSync(marker, { force: true });
}

// ------------------------------------------- orphan cleanup by live pid
async function testOrphanCleanup() {
  const child = spawn(GIT_BASH, ["-c", `"${process.execPath}" "${FIXTURE}" & echo started`], {
    cwd: HERE,
    stdio: ["pipe", "pipe", "pipe"],
    detached: true,
    windowsHide: true,
  });
  let buf = "";
  const ready = await new Promise((resolve) => {
    child.stdout.on("data", (c) => {
      buf += c;
      const line = buf.split(/\r?\n/).find((l) => l.startsWith("ready "));
      if (line) resolve(Object.fromEntries(line.split(/\s+/).slice(1).map((p) => p.split("="))));
    });
  });
  await waitFor(() => !pidAlive(child.pid), 8000);
  const serverPid = Number(ready.pid);
  const rootAlive = pidAlive(serverPid);
  await taskkill(serverPid);
  const gone = await waitFor(() => !pidAlive(serverPid), 6000);
  const closed = await waitFor(async () => !(await portOpen(Number(ready.port))), 6000);
  check(
    "orphan-cleanup-by-recorded-pid",
    rootAlive && gone && closed,
    `server pid=${serverPid} was alive=${rootAlive}; after taskkill gone=${gone} port-closed=${closed}`,
  );
}

console.log(`node ${process.version} · ${os.type()} ${os.release()}\n`);
await testEncoding();
await testSigtermSemantics();
await testPipedNoSoftKill();
await testPtyCtrlC();
await testOrphanCleanup();

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) console.log(`failed: ${failed.map((f) => f.id).join(", ")}`);
