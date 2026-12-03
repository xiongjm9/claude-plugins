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
| `browser_read` | 打开链接，拿最终 URL、标题、可见文本、控件、控制台、网络 |
| `browser_act` | `click` / `fill` / `press` / `wait` / `goto`。点击和输入用 CSS `selector` |
| `browser_state` | 操作之后重新读当前页，不导航 |
| `browser_eval` | 在页面里执行 JavaScript，表达式要有返回值 |
| `browser_shot` | 要看画面时 |
| `browser_cdp` | 上面不够时，直接调当前页的 CDP 方法 |

读完先说明最终 URL、标题、关键可见文本、控制台错误、失败或接口请求。交互后用返回结果或 `browser_state` 确认，不要只说已经点击。

这是一个独立的可见 Chrome，调试端口 9333，配置目录是 `%LOCALAPPDATA%\browser-facts\profile`。登录留在这个窗口里，下次还在。它不是日常 Chrome，也不读取那个配置里的密码。窗口已经开着就复用。

`browser_eval` 和 `browser_cdp` 只作用在这个窗口的当前页。链接只接受 `http` 和 `https`。
