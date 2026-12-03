// Local MCP server: launch one headless Chrome and return page diagnostics.
// Stdout is MCP only. Diagnostics go to stderr.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { stdin, stdout, stderr } from "node:process";

const PORT = Number(process.env.BROWSER_FACTS_PORT || 9333);
const PROFILE =
  process.env.BROWSER_FACTS_PROFILE ||
  join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "browser-facts", "profile");
const HEADLESS = process.env.BROWSER_FACTS_HEADLESS !== "0";

let live = null;
let launching = null;

function log(line) {
  stderr.write(`browser-facts: ${line}\n`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function findBrowser() {
  const candidates = [
    process.env.CDP_BROWSER,
    join(process.env.PROGRAMFILES || "", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env["PROGRAMFILES(X86)"] || "", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
    join(process.env.PROGRAMFILES || "", "Microsoft", "Edge", "Application", "msedge.exe"),
    join(process.env["PROGRAMFILES(X86)"] || "", "Microsoft", "Edge", "Application", "msedge.exe"),
  ].filter(Boolean);
  return candidates.find((path) => existsSync(path)) || null;
}

function httpJson(path, method = "GET") {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { hostname: "127.0.0.1", port: PORT, path, method, timeout: 2000 },
      (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          if (!text) {
            resolve(null);
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch {
            resolve(text);
          }
        });
      },
    );
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("timeout"));
    });
    req.end();
  });
}

async function cdpUp() {
  try {
    const version = await httpJson("/json/version");
    return Boolean(version && version.webSocketDebuggerUrl);
  } catch {
    return false;
  }
}

async function ensureBrowser() {
  if (await cdpUp()) return;
  if (launching) return launching;
  launching = (async () => {
    const exe = findBrowser();
    if (!exe) {
      throw new Error("找不到 Chrome 或 Edge。设置环境变量 CDP_BROWSER 为浏览器 exe 的完整路径。");
    }
    mkdirSync(PROFILE, { recursive: true });
    const args = [
      `--remote-debugging-port=${PORT}`,
      "--remote-allow-origins=*",
      `--user-data-dir=${PROFILE}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-features=Translate,MediaRouter",
      "--new-window",
      "about:blank",
    ];
    if (HEADLESS) args.splice(args.length - 2, 0, "--headless=new", "--disable-gpu");
    const child = spawn(exe, args, { detached: true, stdio: "ignore", windowsHide: HEADLESS });
    child.unref();
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      if (await cdpUp()) return;
      await sleep(200);
    }
    throw new Error(
      `浏览器没有在 15 秒内打开调试端口 ${PORT}。如果窗口已在，先关掉使用该配置目录的窗口再试：${PROFILE}`,
    );
  })();
  try {
    await launching;
  } finally {
    launching = null;
  }
}

function openSocket(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const pending = new Map();
    let nextId = 0;
    const session = {
      ws,
      events: [],
      send(method, params = {}) {
        const id = ++nextId;
        return new Promise((res, rej) => {
          pending.set(id, { res, rej });
          ws.send(JSON.stringify({ id, method, params }));
        });
      },
    };
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error("连接浏览器超时"));
    }, 8000);
    ws.addEventListener("open", () => {
      clearTimeout(timer);
      resolve(session);
    });
    ws.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("浏览器调试连接失败"));
    });
    ws.addEventListener("close", () => {
      if (live && live.ws === ws) live = null;
      for (const item of pending.values()) item.rej(new Error("浏览器调试连接已断开"));
      pending.clear();
    });
    ws.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data));
      if (message.id && pending.has(message.id)) {
        const item = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) item.rej(new Error(message.error.message || "CDP 错误"));
        else item.res(message.result || {});
        return;
      }
      if (message.method) session.events.push(message);
    });
  });
}

async function session() {
  if (live && live.ws.readyState === WebSocket.OPEN) return live;
  await ensureBrowser();
  const list = await httpJson("/json/list");
  const pages = Array.isArray(list)
    ? list.filter((item) => item.type === "page" && item.webSocketDebuggerUrl && !String(item.url || "").startsWith("devtools:"))
    : [];
  if (!pages.length) throw new Error("浏览器里没有可用页面");
  live = await openSocket(pages[0].webSocketDebuggerUrl);
  await live.send("Page.enable");
  await live.send("Runtime.enable");
  await live.send("Network.enable");
  await live.send("Log.enable");
  live.events = [];
  return live;
}

function assertHttp(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("链接无效");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("只打开 http 或 https 链接");
  }
  return url.href;
}

function clip(value, max) {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? "null";
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…已截断，原文 ${text.length} 字符`;
}

const FACTS_EXPRESSION = `(() => {
  const textOf = (el) => (el && (el.innerText || el.textContent) || "").replace(/\\s+/g, " ").trim();
  const controls = [...document.querySelectorAll("input,textarea,select,button,a")].slice(0, 40).map((el) => ({
    tag: el.tagName,
    type: el.getAttribute("type") || "",
    id: el.id || "",
    name: el.getAttribute("name") || "",
    placeholder: el.getAttribute("placeholder") || "",
    text: textOf(el).slice(0, 80),
    href: el.href || ""
  }));
  return {
    url: location.href,
    title: document.title,
    readyState: document.readyState,
    headings: [...document.querySelectorAll("h1,h2,h3")].map((el) => textOf(el)).filter(Boolean).slice(0, 30),
    text: textOf(document.body).slice(0, 4000),
    controls: controls.slice(0, 20)
  };
})()`;

const DIAG_EXPRESSION = `(() => {
  const nav = performance.getEntriesByType("navigation")[0];
  const slowResources = performance.getEntriesByType("resource")
    .filter((entry) => entry.duration >= 300)
    .sort((a, b) => b.duration - a.duration)
    .slice(0, 12)
    .map((entry) => ({
      name: String(entry.name).slice(0, 180),
      type: entry.initiatorType,
      ms: Math.round(entry.duration)
    }));
  return {
    domNodes: document.querySelectorAll("*").length,
    navigation: nav ? {
      ms: Math.round(nav.duration),
      domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
      load: Math.round(nav.loadEventEnd)
    } : null,
    slowResources
  };
})()`;

async function evaluate(page, expression) {
  const result = await page.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) {
    const text = result.exceptionDetails.exception?.description || result.exceptionDetails.text || "脚本执行失败";
    throw new Error(text);
  }
  return result.result?.value;
}

async function waitReady(page, timeout) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try {
      const state = await evaluate(page, "document.readyState");
      if (state === "complete") return;
    } catch {
      // The page context may restart during navigation.
    }
    await sleep(200);
  }
}

function argText(arg) {
  if (!arg) return "";
  if (Object.prototype.hasOwnProperty.call(arg, "value")) return String(arg.value).slice(0, 400);
  if (arg.description) return String(arg.description).slice(0, 400);
  if (arg.unserializableValue) return String(arg.unserializableValue);
  return arg.type || "";
}

function finishTiming(row, timestamp) {
  if (row && row.started != null && timestamp != null) row.ms = Math.round((timestamp - row.started) * 1000);
}

function collectSide(page) {
  const network = new Map();
  const consoleLines = [];
  for (const event of page.events) {
    if (event.method === "Network.requestWillBeSent") {
      const request = event.params.request || {};
      network.set(event.params.requestId, {
        url: request.url,
        method: request.method,
        type: event.params.type || "",
        status: 0,
        error: "",
        started: event.params.timestamp,
      });
    } else if (event.method === "Network.responseReceived") {
      const row = network.get(event.params.requestId) || { url: event.params.response?.url || "", method: "", type: event.params.type || "" };
      row.status = event.params.response?.status || 0;
      row.type = event.params.type || row.type;
      finishTiming(row, event.params.timestamp);
      network.set(event.params.requestId, row);
    } else if (event.method === "Network.loadingFinished") {
      const row = network.get(event.params.requestId);
      finishTiming(row, event.params.timestamp);
    } else if (event.method === "Network.loadingFailed") {
      const row = network.get(event.params.requestId) || { url: "", method: "", type: event.params.type || "", status: 0 };
      row.error = event.params.errorText || "failed";
      finishTiming(row, event.params.timestamp);
      network.set(event.params.requestId, row);
    } else if (event.method === "Runtime.consoleAPICalled") {
      consoleLines.push({
        level: event.params.type,
        text: (event.params.args || []).map(argText).join(" ").slice(0, 500),
      });
    } else if (event.method === "Runtime.exceptionThrown") {
      consoleLines.push({
        level: "exception",
        text: (event.params.exceptionDetails?.exception?.description || event.params.exceptionDetails?.text || "exception").slice(0, 500),
      });
    } else if (event.method === "Log.entryAdded") {
      consoleLines.push({
        level: event.params.entry?.level || "log",
        text: String(event.params.entry?.text || "").slice(0, 500),
      });
    }
  }
  const rows = [...network.values()].filter((row) => {
    const type = row.type;
    return type === "XHR" || type === "Fetch" || type === "Document" || row.status >= 400 || row.error;
  });
  return {
    network: rows.slice(0, 40),
    console: consoleLines.filter((line) => line.level === "error" || line.level === "exception" || line.level === "warning").slice(-25),
  };
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("页面无响应")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function buildProblems(side, diag, pageError) {
  const problems = [];
  if (pageError) problems.push(pageError);
  for (const line of side.console) {
    if (line.level === "error" || line.level === "exception") problems.push(`console: ${line.text}`);
  }
  for (const row of side.network) {
    if (row.status >= 400 || row.error) problems.push(`${row.status || "fail"} ${row.method || ""} ${row.url} ${row.error || ""}`.trim());
    else if (row.ms >= 1000) problems.push(`slow ${row.ms}ms ${row.url}`);
  }
  if (diag?.navigation?.ms >= 3000) problems.push(`navigation ${diag.navigation.ms}ms`);
  for (const resource of diag?.slowResources || []) {
    if (resource.ms >= 1000) problems.push(`resource ${resource.ms}ms ${resource.name}`);
  }
  return problems.slice(0, 25);
}

async function readFacts(page) {
  const side = collectSide(page);
  let facts = null;
  let diag = null;
  let pageError = "";
  try {
    facts = await withTimeout(evaluate(page, FACTS_EXPRESSION), 2500);
  } catch (error) {
    pageError = error instanceof Error ? error.message : String(error);
  }
  try {
    diag = await withTimeout(evaluate(page, DIAG_EXPRESSION), 2500);
  } catch (error) {
    if (!pageError) pageError = error instanceof Error ? error.message : String(error);
  }
  const again = collectSide(page);
  const merged = {
    network: again.network.length ? again.network : side.network,
    console: again.console.length ? again.console : side.console,
  };
  return {
    problems: buildProblems(merged, diag, pageError),
    pageError,
    url: facts?.url || "",
    title: facts?.title || "",
    readyState: facts?.readyState || "",
    headings: facts?.headings || [],
    text: facts?.text || "",
    controls: facts?.controls || [],
    domNodes: diag?.domNodes ?? null,
    navigation: diag?.navigation || null,
    slowResources: diag?.slowResources || [],
    network: merged.network.map(({ started, ...row }) => row),
    console: merged.console,
  };
}

async function browserRead(args) {
  const url = assertHttp(args.url);
  const waitMs = Number.isFinite(args.waitMs) ? Math.min(Math.max(args.waitMs, 500), 30000) : 8000;
  const page = await session();
  page.events = [];
  const nav = await page.send("Page.navigate", { url });
  if (nav.errorText) throw new Error(nav.errorText);
  await waitReady(page, waitMs);
  await sleep(400);
  const facts = await readFacts(page);
  return {
    port: PORT,
    profile: PROFILE,
    ...facts,
  };
}

async function browserState() {
  const page = await session();
  const facts = await readFacts(page);
  return { port: PORT, profile: PROFILE, ...facts };
}

async function browserEval(args) {
  if (!args.expression || typeof args.expression !== "string") throw new Error("缺少 expression");
  const page = await session();
  const value = await evaluate(page, args.expression);
  return { value };
}

const KEYS = {
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Tab: { key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 },
  Escape: { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 },
  Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
  ArrowDown: { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 },
  ArrowUp: { key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38 },
};

async function mouseClick(page, selector) {
  const box = await evaluate(
    page,
    `(() => {
      const el = document.querySelector(${JSON.stringify(selector)});
      if (!el) return null;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
    })()`,
  );
  if (!box || box.w <= 0 || box.h <= 0) throw new Error(`找不到元素: ${selector}`);
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x, y: box.y });
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: box.x, y: box.y, button: "left", clickCount: 1 });
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: box.x, y: box.y, button: "left", clickCount: 1 });
}

async function pressKey(page, key) {
  const named = KEYS[key];
  if (named) {
    await page.send("Input.dispatchKeyEvent", { type: "keyDown", ...named });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", ...named });
    return;
  }
  await page.send("Input.insertText", { text: key });
}

async function browserAct(args) {
  const page = await session();
  const action = args.action;
  if (action === "goto") {
    return browserRead({ url: args.url, waitMs: args.waitMs });
  }
  if (action === "click") {
    if (!args.selector) throw new Error("click 需要 selector");
    await mouseClick(page, args.selector);
    await sleep(300);
  } else if (action === "fill") {
    if (!args.selector) throw new Error("fill 需要 selector");
    await mouseClick(page, args.selector);
    await page.send("Input.dispatchKeyEvent", {
      type: "keyDown",
      modifiers: 2,
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
    });
    await page.send("Input.dispatchKeyEvent", {
      type: "keyUp",
      modifiers: 2,
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
    });
    await page.send("Input.insertText", { text: args.text == null ? "" : String(args.text) });
    await sleep(200);
  } else if (action === "press") {
    if (!args.key) throw new Error("press 需要 key");
    if (args.selector) await mouseClick(page, args.selector);
    await pressKey(page, args.key);
    await sleep(200);
  } else if (action === "wait") {
    await sleep(Number.isFinite(args.ms) ? Math.min(Math.max(args.ms, 0), 30000) : 500);
  } else {
    throw new Error("action 只能是 click、fill、press、wait、goto");
  }
  const facts = await readFacts(page);
  return {
    action,
    url: facts.url,
    title: facts.title,
    text: facts.text.slice(0, 2000),
    console: facts.console,
    network: facts.network,
  };
}

async function browserShot() {
  const page = await session();
  const shot = await page.send("Page.captureScreenshot", { format: "png" });
  const data = shot.data || "";
  if (data.length > 1_800_000) {
    const file = join(tmpdir(), `browser-facts-${Date.now()}.png`);
    const { writeFileSync } = await import("node:fs");
    writeFileSync(file, Buffer.from(data, "base64"));
    return { content: [{ type: "text", text: `截图太大，已写入 ${file}` }] };
  }
  return {
    content: [
      { type: "text", text: "当前页面截图" },
      { type: "image", mimeType: "image/png", data },
    ],
  };
}

async function browserCdp(args) {
  if (!args.method || typeof args.method !== "string") throw new Error("缺少 method");
  const page = await session();
  const result = await page.send(args.method, args.params && typeof args.params === "object" ? args.params : {});
  return result;
}

const TOOLS = [
  {
    name: "browser_read",
    description: "打开一个 http(s) 链接并返回诊断数据：problems、控制台错误、失败或慢请求、DOM 规模、可见文本。默认无头 Chrome，不需要人看窗口。",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", description: "要打开的 http 或 https 链接" },
        waitMs: { type: "number", description: "等待页面完成的毫秒数，默认 8000，最大 30000" },
      },
      required: ["url"],
    },
  },
  {
    name: "browser_state",
    description: "不导航，重新读取当前页的可见文本、控制台和网络。点击或输入之后用它看结果。",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "browser_eval",
    description: "在当前页执行 JavaScript 并返回值。用表达式或立即执行函数，需要返回值。可以读运行时状态、localStorage、DOM。",
    inputSchema: {
      type: "object",
      properties: {
        expression: { type: "string", description: "页面里执行的 JavaScript" },
      },
      required: ["expression"],
    },
  },
  {
    name: "browser_act",
    description: "在当前页做真实输入：click、fill、press、wait、goto。click/fill/press 用 CSS selector。",
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["click", "fill", "press", "wait", "goto"] },
        selector: { type: "string" },
        text: { type: "string" },
        key: { type: "string", description: "Enter、Tab、Escape、Backspace、ArrowDown、ArrowUp，或要输入的文本" },
        url: { type: "string" },
        ms: { type: "number" },
        waitMs: { type: "number" },
      },
      required: ["action"],
    },
  },
  {
    name: "browser_shot",
    description: "截取当前页面视口，返回图片。",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "browser_cdp",
    description: "对当前页调用任意 Chrome DevTools Protocol 方法，例如 CSS.getComputedStyleForNode、Network.getCookies、Emulation.setDeviceMetricsOverride。",
    inputSchema: {
      type: "object",
      properties: {
        method: { type: "string" },
        params: { type: "object" },
      },
      required: ["method"],
    },
  },
];

async function callTool(name, args) {
  if (name === "browser_read") return { text: clip(await browserRead(args || {}), 20000) };
  if (name === "browser_state") return { text: clip(await browserState(), 20000) };
  if (name === "browser_eval") return { text: clip(await browserEval(args || {}), 15000) };
  if (name === "browser_act") return { text: clip(await browserAct(args || {}), 15000) };
  if (name === "browser_shot") return await browserShot();
  if (name === "browser_cdp") return { text: clip(await browserCdp(args || {}), 20000) };
  throw new Error(`未知工具 ${name}`);
}

function toolResult(payload, isError) {
  if (payload && payload.content) return { content: payload.content, isError: Boolean(isError) };
  return { content: [{ type: "text", text: payload.text }], isError: Boolean(isError) };
}

const handlers = {
  async initialize(params) {
    return {
      protocolVersion: params?.protocolVersion || "2024-11-05",
      capabilities: { tools: {} },
      serverInfo: { name: "browser-facts", version: "1.0.0" },
    };
  },
  async "tools/list"() {
    return { tools: TOOLS };
  },
  async "tools/call"(params) {
    try {
      const payload = await callTool(params?.name, params?.arguments || {});
      return toolResult(payload, false);
    } catch (error) {
      return toolResult({ text: error instanceof Error ? error.message : String(error) }, true);
    }
  },
  async ping() {
    return {};
  },
};

function send(message) {
  const body = JSON.stringify(message);
  stdout.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
}

async function handle(message) {
  if (!message || message.jsonrpc !== "2.0") return;
  if (message.id === undefined || message.id === null) return;
  const handler = handlers[message.method];
  if (!handler) {
    send({ jsonrpc: "2.0", id: message.id, error: { code: -32601, message: `未知方法 ${message.method}` } });
    return;
  }
  try {
    const result = await handler(message.params || {});
    send({ jsonrpc: "2.0", id: message.id, result });
  } catch (error) {
    send({
      jsonrpc: "2.0",
      id: message.id,
      error: { code: -32603, message: error instanceof Error ? error.message : String(error) },
    });
  }
}

let chain = Promise.resolve();
let buffer = Buffer.alloc(0);
stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  while (buffer.length && (buffer[0] === 0x20 || buffer[0] === 0x09 || buffer[0] === 0x0a || buffer[0] === 0x0d)) {
    buffer = buffer.slice(1);
  }
  while (buffer.length) {
    if (buffer[0] === 0x7b) {
      let depth = 0;
      let inString = false;
      let escaped = false;
      let end = -1;
      const text = buffer.toString("utf8");
      for (let i = 0; i < text.length; i += 1) {
        const char = text[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (char === "\\") escaped = true;
          else if (char === '"') inString = false;
          continue;
        }
        if (char === '"') inString = true;
        else if (char === "{") depth += 1;
        else if (char === "}") {
          depth -= 1;
          if (depth === 0) {
            end = i;
            break;
          }
        }
      }
      if (end < 0) return;
      const raw = text.slice(0, end + 1);
      buffer = Buffer.from(text.slice(end + 1), "utf8");
      const message = JSON.parse(raw);
      chain = chain.then(() => handle(message)).catch((error) => log(error instanceof Error ? error.message : String(error)));
      continue;
    }
    const headerEnd = buffer.indexOf("\r\n\r\n");
    if (headerEnd < 0) return;
    const header = buffer.slice(0, headerEnd).toString("utf8");
    const match = /Content-Length:\s*(\d+)/i.exec(header);
    if (!match) {
      buffer = buffer.slice(headerEnd + 4);
      continue;
    }
    const length = Number(match[1]);
    const start = headerEnd + 4;
    if (buffer.length < start + length) return;
    const raw = buffer.slice(start, start + length).toString("utf8");
    buffer = buffer.slice(start + length);
    const message = JSON.parse(raw);
    chain = chain.then(() => handle(message)).catch((error) => log(error instanceof Error ? error.message : String(error)));
  }
});

stdin.resume();
log(`ready on 127.0.0.1:${PORT}`);
