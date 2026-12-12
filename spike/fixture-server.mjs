// Fake dev server: binds a port, spawns a grandchild, then idles.
// Emits a "ready" line the way vite/astro/etc. do.
import http from "node:http";
import { spawn } from "node:child_process";

const grandchild = spawn(
  process.execPath,
  ["-e", "setInterval(() => {}, 1000)"],
  { stdio: "ignore", windowsHide: true },
);

const server = http.createServer((_req, res) => res.end("ok"));
server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  console.log(
    `ready pid=${process.pid} ppid=${process.ppid} grandchild=${grandchild.pid} port=${port}`,
  );
});

setInterval(() => {}, 1000);
