import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const serverPath = join(import.meta.dirname, "..", "server.mjs");

function listen(handler) {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function killProfile(profile) {
  const command = [
    "$needle = $env:BROWSER_FACTS_NEEDLE",
    "Get-CimInstance Win32_Process |",
    "  Where-Object { $_.Name -match '^(chrome|msedge)\\.exe$' -and $_.CommandLine -and $_.CommandLine.Contains($needle) } |",
    "  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }",
  ].join(" ");
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-Command", command],
      { env: { ...process.env, BROWSER_FACTS_NEEDLE: profile } },
      () => resolve(),
    );
  });
}

function mcp(child) {
  let buffer = Buffer.alloc(0);
  const waiters = new Map();
  child.stdout.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (true) {
      const headerEnd = buffer.indexOf("\r\n\r\n");
      if (headerEnd < 0) return;
      const header = buffer.slice(0, headerEnd).toString("utf8");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) throw new Error(`bad mcp header: ${header}`);
      const length = Number(match[1]);
      const start = headerEnd + 4;
      if (buffer.length < start + length) return;
      const message = JSON.parse(buffer.slice(start, start + length).toString("utf8"));
      buffer = buffer.slice(start + length);
      const waiter = waiters.get(message.id);
      if (waiter) {
        waiters.delete(message.id);
        waiter(message);
      }
    }
  });
  let nextId = 0;
  return (method, params) => {
    const id = ++nextId;
    const body = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    child.stdin.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 40000);
      waiters.set(id, (message) => {
        clearTimeout(timer);
        resolve(message);
      });
    });
  };
}

test("opens a page and reads console, network, and a click", async () => {
  const profile = await mkdtemp(join(tmpdir(), "browser-facts-"));
  const port = await freePort();
  const site = await listen((req, res) => {
    if (req.url.startsWith("/api/missing")) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end('{"ok":false}');
      return;
    }
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(`<!doctype html><meta charset="utf-8"><title>facts-fixture</title>
      <h1>团期单元格</h1>
      <input id="name" placeholder="名称">
      <button id="go">点我</button>
      <p id="out"></p>
      <script>
        console.error("fixture-console-error");
        fetch("/api/missing");
        document.getElementById("go").onclick = () => {
          document.getElementById("out").textContent = "已点击";
        };
      </script>`);
  });
  const sitePort = site.address().port;
  const child = spawn(process.execPath, [serverPath], {
    stdio: ["pipe", "pipe", "pipe"],
    env: {
      ...process.env,
      BROWSER_FACTS_PORT: String(port),
      BROWSER_FACTS_PROFILE: profile,
      BROWSER_FACTS_HEADLESS: "1",
    },
  });
  let stderr = "";
  child.stderr.on("data", (chunk) => {
    stderr += chunk.toString("utf8");
  });
  const call = mcp(child);
  try {
    const init = await call("initialize", { protocolVersion: "2024-11-05", capabilities: {} });
    assert.equal(init.result.serverInfo.name, "browser-facts");
    const listed = await call("tools/list", {});
    assert.ok(listed.result.tools.some((tool) => tool.name === "browser_read"));

    const opened = await call("tools/call", {
      name: "browser_read",
      arguments: { url: `http://127.0.0.1:${sitePort}/` },
    });
    assert.equal(opened.result.isError, false, `${opened.result.content?.[0]?.text}\n${stderr}`);
    const facts = JSON.parse(opened.result.content[0].text);
    assert.equal(facts.title, "facts-fixture");
    assert.match(facts.text, /团期单元格/);
    assert.ok(facts.console.some((line) => line.text.includes("fixture-console-error")));
    assert.ok(facts.network.some((row) => row.url.includes("/api/missing") && row.status === 500));
    assert.ok(facts.problems.some((line) => line.includes("fixture-console-error")));
    assert.ok(facts.problems.some((line) => line.includes("500") && line.includes("/api/missing")));

    const clicked = await call("tools/call", {
      name: "browser_act",
      arguments: { action: "click", selector: "#go" },
    });
    assert.equal(clicked.result.isError, false, clicked.result.content?.[0]?.text);
    assert.match(clicked.result.content[0].text, /已点击/);

    const filled = await call("tools/call", {
      name: "browser_act",
      arguments: { action: "fill", selector: "#name", text: "直客" },
    });
    assert.equal(filled.result.isError, false, filled.result.content?.[0]?.text);
    const value = await call("tools/call", {
      name: "browser_eval",
      arguments: { expression: "document.querySelector('#name').value" },
    });
    assert.equal(value.result.isError, false, value.result.content?.[0]?.text);
    assert.match(value.result.content[0].text, /直客/);
  } finally {
    try { child.kill(); } catch { /* already exited */ }
    site.close();
    await killProfile(profile);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
});
