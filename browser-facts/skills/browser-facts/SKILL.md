---
name: browser-facts
description: >-
  用户给出网址，或要看页面真实数据、控制台、网络请求、点击、输入、跑页面脚本时使用。
  Use when the user pastes a URL or asks for live browser facts, console, network, clicks, typing, or page JavaScript.
  Call the browser-facts MCP tool browser_read first. Do not use Antigravity's built-in browser subagent or port 9222.
---

# 浏览器事实

用户一给链接就调用 `browser_read`，`url` 原样传入。不要先问。不要调用 `invoke_subagent`（哪怕 `TypeName` 是 `browser`），不要走内置浏览器，不要去连 9222。内置浏览器调用会被钩子拒绝。

工具名可能带前缀。用名称以这些结尾的工具：

| 工具 | 何时 |
| --- | --- |
| `browser_read` | 打开链接。先看返回里的 `problems`、控制台错误、失败请求和超过 1 秒的请求 |
| `browser_act` | 要复现交互时再用。`click` / `fill` / `press` / `wait` / `goto` |
| `browser_state` | 操作之后重新读当前页 |
| `browser_eval` | 页面脚本能直接验证某个判断时再用 |
| `browser_shot` | 问题只能从画面判断时再用 |
| `browser_cdp` | 上面不够时再调当前页的 CDP |

读完先根据 `problems` 定位原因，再去对代码。页面无响应时，用已经拿到的控制台和网络继续查，不要改走内置浏览器。不要复述整页文本。

浏览器默认无头，端口 9333，配置目录 `%LOCALAPPDATA%\browser-facts\profile`。登录留在这个配置里。已有进程就复用。

`browser_eval` 和 `browser_cdp` 只作用在这个窗口的当前页。链接只接受 `http` 和 `https`。
