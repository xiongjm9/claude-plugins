# browser-facts

对话里给一个链接，就用无头 Chrome 打开它，一次返回诊断数据：`problems`、控制台错误、失败或慢请求、DOM 规模和一段可见文本。默认不弹窗。需要登录时把环境变量 `BROWSER_FACTS_HEADLESS` 设为 `0` 再启动一次。

给 DeepSeek Harness 和 Antigravity 用。Antigravity 里一旦调用内置浏览器（`invoke_subagent` 且 `TypeName` 为 `browser`，或 `navigate_page`），`hooks.json` 会直接拒绝，并要求改用 `browser_read`。不挂日常 Chrome 的 9222。

## 运行位置

- 调试端口：`127.0.0.1:9333`
- 配置目录：`%LOCALAPPDATA%\browser-facts\profile`（登录会留在这里）
- 只打开 `http` 和 `https`

## 工具

| 工具 | 作用 |
| --- | --- |
| `browser_read` | 打开链接并返回页面事实 |
| `browser_state` | 不导航，重读当前页 |
| `browser_act` | `click` / `fill` / `press` / `wait` / `goto` |
| `browser_eval` | 在当前页执行 JavaScript |
| `browser_shot` | 截取当前视口 |
| `browser_cdp` | 对当前页调用任意 CDP 方法 |

## 安装

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\claude-plugins\browser-facts\install.ps1
```

`install.ps1` 调用同目录的 `install-config.mjs` 改配置。脚本会：

- 把本目录接到 Antigravity 插件目录
- 把技能接到 `~/.agents/skills/browser-facts`，再同步到 Claude / Gemini / Grok 的技能目录
- 在 Antigravity 的 `mcp_config.json` 和 DeepSeek Harness 桌面 profile 的 `cordis.patch.yml` 里登记这个服务

改完配置后，完整退出并重新打开 Antigravity 和 DeepSeek Harness。只关窗口不会重新加载。

## 检查

```powershell
node --test D:\claude-plugins\browser-facts\test\read.test.mjs
```
