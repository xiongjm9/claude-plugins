# 浏览器只用 browser-facts

用户给出 http 或 https 链接，或要看页面、控制台、网络、点击、输入时，只调用 MCP 工具 `browser_read`。后续用 `browser_act`、`browser_state`、`browser_eval`、`browser_shot`、`browser_cdp`。

不要调用 `invoke_subagent` 去启动 `TypeName` 为 `browser` 的子代理，也不要调用 `open_browser_url`、`navigate_page`、`new_page`、`take_snapshot`。那是 Antigravity 内置浏览器，调用会被拒绝。
