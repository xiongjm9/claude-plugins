# grill-me

对方案做「拷问式」需求澄清：不停追问设计/方案的每个分支，一次一个问题，直到达成共识。用于压力测试方案、给设计挑毛病，或直接说「grill me」「拷问我」。

上游：<https://github.com/RobMitt/grill-me-skill>，vendored 副本，快照 commit `31d61d6`。上游只有 `README.md` + `SKILL.md` 两个文件。

## 安装

技能实体在本目录，从仓库目录运行安装脚本（幂等，只建 junction，不复制不删除）：

```powershell
powershell -ExecutionPolicy Bypass -File "D:\claude-plugins\grill-me\install.ps1"
```

脚本建 `~/.agents/skills/grill-me` → 本目录，再把各客户端技能目录下的同名项链到 `~/.agents/skills/grill-me`（客户端目录不存在则跳过）。

各客户端加载点与覆盖方式：

| 客户端 | 目录 | 覆盖方式 |
| --- | --- | --- |
| 公共 Agent | `~/.agents/skills` | junction → 本目录 |
| Claude Code | `~/.claude/skills` | junction |
| Gemini CLI | `~/.gemini/skills` | junction |
| Grok CLI | `~/.grok/skills` | junction |
| CC Switch | `~/.cc-switch/skills` | junction（`skills-sync.ps1` 默认客户端列表未含它，本脚本已覆盖） |
| Antigravity | `~/.gemini/config/skills` | 不放：走 `~/.gemini/config/skills.json` 的 entries，已包含 `~/.agents/skills` |
| DeepSeek Harness | `~/.dsh/skills` | 不放：走 skills-manager 的 `agents` 源（`~/.agents/skills`） |

DSH 的 skills-manager 另有 `state.json` 控制启停（`disabledSkills.agents` 里目前只禁用了 `grill-video`），新技能默认启用。

`install.ps1` 必须存为 UTF-8 带 BOM，否则 PowerShell 5.1 按 GBK 解析中文会报语法错误。



## 本地改动

- `SKILL.md` 的 `description` 末尾追加了中文触发词，让中文说法也能命中；其余内容与上游一致。

## 用法

说「grill me」「拷问一下我的方案」，或直接要求审方案。技能会用 `AskUserQuestion` 每次问一个问题，逐步走完决策树，最后给出决策摘要。
