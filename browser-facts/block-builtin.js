"use strict";

const OURS = ["browser_read", "browser_state", "browser_act", "browser_eval", "browser_shot", "browser_cdp"];
const BUILTIN = new Set([
  "open_browser_url",
  "navigate_page",
  "new_page",
  "list_pages",
  "select_page",
  "close_page",
  "take_snapshot",
  "take_screenshot",
  "list_console_messages",
  "list_network_requests",
  "get_console_message",
  "get_network_request",
  "get_css_styles",
  "evaluate_script",
]);

const DENY = {
  decision: "deny",
  reason: "不要用 Antigravity 内置浏览器或 browser 子代理。改调用 MCP 工具 browser_read，把用户给的链接原样放进 url。",
};

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
}

function callOf(input) {
  return input.toolCall || input.tool_call || input.ToolCall || {};
}

function isOurs(name) {
  const lower = name.toLowerCase();
  return OURS.some((tool) => lower === tool || lower.endsWith(`/${tool}`) || lower.endsWith(`_${tool}`));
}

function isBrowserSubagent(value, key) {
  if (typeof value === "string") {
    return /type|name|subagent|role/i.test(key || "") && value.trim().toLowerCase() === "browser";
  }
  if (!value || typeof value !== "object") return false;
  return Object.entries(value).some(([childKey, child]) => isBrowserSubagent(child, childKey));
}

async function main() {
  let decision = { decision: "allow" };
  try {
    const input = JSON.parse((await readStdin()) || "{}");
    const call = callOf(input);
    const name = String(call.name || call.Name || "").toLowerCase();
    let args = call.args || call.Args || call.arguments || call.Arguments || {};
    if (typeof args === "string") {
      try {
        args = JSON.parse(args);
      } catch {
        args = {};
      }
    }
    if (!isOurs(name) && (BUILTIN.has(name) || (name === "invoke_subagent" && isBrowserSubagent(args, "")))) {
      decision = DENY;
    }
  } catch {
    decision = { decision: "allow" };
  }
  process.stdout.write(JSON.stringify(decision));
}

main();
