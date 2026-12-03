import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

const home = homedir();
const backup = join(home, ".dsh", "backups", "2026-12-03-browser-facts");
const server = "D:/claude-plugins/browser-facts/server.mjs";
const node = "C:/Program Files/nodejs/node.exe";

function keep(file) {
  const dest = join(backup, basename(file));
  if (!existsSync(dest)) copyFileSync(file, dest);
}

const mcpPath = join(home, ".gemini", "config", "mcp_config.json");
keep(mcpPath);
const mcp = JSON.parse(readFileSync(mcpPath, "utf8"));
mcp.mcpServers = mcp.mcpServers || {};
mcp.mcpServers["browser-facts"] = { type: "stdio", command: node, args: [server] };
writeFileSync(mcpPath, `${JSON.stringify(mcp, null, 2)}\n`);

const configPath = join(home, ".gemini", "config", "config.json");
keep(configPath);
const config = JSON.parse(readFileSync(configPath, "utf8"));
config.plugins = config.plugins || {};
config.plugins["browser-facts"] = { enabled: true };
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

const cordis = join(home, ".dsh", "profiles", "desktop", "cordis.patch.yml");
keep(cordis);
let text = readFileSync(cordis, "utf8");
if (!text.includes("id: mcp-browser-facts")) {
  const marker = "- id: ui-theme";
  if (!text.includes(marker)) throw new Error(`cordis marker missing: ${marker}`);
  const block = [
    "- id: mcp-browser-facts",
    '  name: "@deepseek-ai/dsh-mcp-client"',
    "  config:",
    "    serverName: browser-facts",
    "    transport: stdio",
    '    command: "C:/Program Files/nodejs/node.exe"',
    "    args:",
    '      - "D:/claude-plugins/browser-facts/server.mjs"',
    "    failOnStartupError: false",
    "    toolCallTimeoutMs: 90000",
    "",
  ].join("\n");
  text = text.replace(marker, block + marker);
  writeFileSync(cordis, text);
}

console.log("config patched");
console.log(`mcp:${Object.keys(mcp.mcpServers).sort().join(",")}`);
console.log(`plugin-enabled:${config.plugins["browser-facts"].enabled}`);
console.log(`cordis:${text.includes("id: mcp-browser-facts")}`);
