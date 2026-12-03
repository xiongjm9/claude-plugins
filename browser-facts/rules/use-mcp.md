# 浏览器只用 browser-facts

用户给出 http 或 https 链接，或要查页面问题时，只调用 MCP 工具 `browser_read`。先根据返回的 `problems`、控制台错误和失败或慢请求定位原因。不要为了给人看而截图。

不要调用 `invoke_subagent` 去启动 `TypeName` 为 `browser` 的子代理，也不要调用 `open_browser_url`、`navigate_page`、`new_page`、`take_snapshot`。那是 Antigravity 内置浏览器，调用会被拒绝。
