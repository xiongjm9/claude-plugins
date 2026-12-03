import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { test } from "node:test";

const script = join(import.meta.dirname, "..", "block-builtin.js");

function decide(input) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk.toString("utf8");
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`exit ${code}: ${out}`));
      else resolve(JSON.parse(out));
    });
    child.stdin.end(JSON.stringify(input));
  });
}

test("blocks the built-in browser subagent and allows other tools", async () => {
  const browser = await decide({
    toolCall: {
      name: "invoke_subagent",
      args: { Model: "flash", TypeName: "browser", Prompt: "打开页面" },
    },
  });
  assert.equal(browser.decision, "deny");

  const research = await decide({
    toolCall: { name: "invoke_subagent", args: { TypeName: "research", Prompt: "看代码" } },
  });
  assert.equal(research.decision, "allow");

  const ours = await decide({
    toolCall: { name: "browser_read", args: { url: "http://127.0.0.1:8080/" } },
  });
  assert.equal(ours.decision, "allow");

  const navigate = await decide({
    toolCall: { name: "navigate_page", args: { url: "http://127.0.0.1:8080/", pageId: 1 } },
  });
  assert.equal(navigate.decision, "deny");
});
