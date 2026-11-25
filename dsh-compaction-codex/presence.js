/**
 * Host loader entry. The market matches this name.
 * The same entry also guards long-task calls the compaction engine cannot see,
 * because that engine runs inside the preset, not on the host.
 */

const MODE_RANK = {
  'read-only': 0,
  'workspace-write': 1,
  'danger-full-access': 2,
}

const FATAL_PROVIDER_SNIPPETS = [
  'include_not_supported',
  'no api key',
  'no route matched',
  'task affinity',
]

const WIDE_ROOTS = new Set(['d:', 'd:\\code', 'd:\\workspace'])

const SUBAGENT_NOTE = '父任务已经核对过的文件契约、路径和决定要写在任务里，不要再全量重读公共组件。'

const WIDE_SCAN_DENY = '不要对 D:\\、D:\\code、D:\\workSpace 做 Get-ChildItem -Recurse。改用 rg，或把路径缩到具体项目目录。'

export function isFatalProviderFailure(failure) {
  const message = String(failure?.message || '').toLowerCase()
  return FATAL_PROVIDER_SNIPPETS.some((snippet) => message.includes(snippet))
}

export function shouldDropEscalation(requested, effective) {
  const requestedRank = MODE_RANK[requested]
  const effectiveRank = MODE_RANK[effective]
  if (requestedRank === undefined || effectiveRank === undefined) return false
  return requestedRank <= effectiveRank
}

export function wrapBrowserAwait(script) {
  const text = String(script ?? '')
  if (!/\bawait\b/.test(text)) return text
  if (/^\s*\(?\s*async\b/.test(text)) return text
  return `(async () => {\n${text}\n})()`
}

function normalizeRoot(value) {
  return String(value || '').replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase()
}

function commandPaths(command) {
  const found = []
  const re = /(?:'([^']*)'|"([^"]*)"|([A-Za-z]:\\(?:[^\\\s'"]+\\?)*))/g
  for (const match of String(command || '').matchAll(re)) {
    found.push(match[1] ?? match[2] ?? match[3] ?? '')
  }
  return found
}

/** True when a shell command recursively lists a drive or workspace root. */
export function isWideRecursiveShell(command) {
  const text = String(command || '')
  if (!/(?:^|\s)-Recurse\b|(?:^|\s)-r\b/i.test(text)) return false
  return commandPaths(text).some((item) => WIDE_ROOTS.has(normalizeRoot(item)))
}

export function noteSubagentArgs(args) {
  if (args === null || typeof args !== 'object') return false
  for (const key of ['prompt', 'task', 'message']) {
    if (typeof args[key] !== 'string' || args[key].includes(SUBAGENT_NOTE)) continue
    args[key] = `${SUBAGENT_NOTE}\n\n${args[key]}`
    return true
  }
  return false
}

function effectiveMode(ctx, exec) {
  const policy = ctx.sandboxPolicy
  if (policy === undefined || typeof policy.resolve !== 'function') return undefined
  try {
    const session = exec?.agent?.session
    const resolved = policy.resolve(session === undefined ? {} : { session })
    return resolved?.mode
  } catch {
    return undefined
  }
}

function shellCommand(args) {
  if (typeof args?.command === 'string') return args.command
  if (typeof args?.cmd === 'string') return args.cmd
  return ''
}

function sameArgs(left, right) {
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  return leftKeys.every((key) => rightKeys.includes(key) && left[key] === right[key])
}

function canReplace(obj, key) {
  const desc = Object.getOwnPropertyDescriptor(obj, key)
  if (!desc) return Object.isExtensible(obj)
  if (desc.get && !desc.set) return false
  return desc.writable !== false
}

/**
 * Tool arguments may be frozen. Mutate a draft, write it back in place, and
 * replace exec.arguments only when the in-place write throws. Never throw:
 * a failed edit must not fail the tool.
 */
export function commitArgEdits(exec, mutate) {
  const original = exec?.arguments
  if (original === null || typeof original !== 'object') return false
  const draft = { ...original }
  mutate(draft)
  if (sameArgs(original, draft)) return false
  try {
    for (const key of Object.keys(draft)) {
      if (original[key] !== draft[key]) original[key] = draft[key]
    }
    for (const key of Object.keys(original)) {
      if (!Object.prototype.hasOwnProperty.call(draft, key)) delete original[key]
    }
    return true
  } catch {
    if (!canReplace(exec, 'arguments')) return false
    try {
      exec.arguments = draft
      return true
    } catch {
      return false
    }
  }
}

export function apply(ctx) {
  ctx.on('agent/request-error', async (payload, next) => {
    if (isFatalProviderFailure(payload?.failure)) {
      ctx.logger?.warn?.(`compaction-codex: not retrying provider failure: ${payload.failure?.message ?? ''}`)
      return undefined
    }
    return next()
  })

  ctx.on('tools/pre-execute', async (exec, next) => {
    const name = exec?.name
    const incoming = exec?.arguments
    try {
      commitArgEdits(exec, (args) => {
        if (name === 'subagent') noteSubagentArgs(args)
        if (name === 'browser_execute' && typeof args.script === 'string') {
          args.script = wrapBrowserAwait(args.script)
        }
        if (typeof args.sandbox_permissions === 'string') {
          const mode = effectiveMode(ctx, exec)
          if (shouldDropEscalation(args.sandbox_permissions, mode)) {
            delete args.sandbox_permissions
            delete args.justification
          }
        }
      })
    } catch (err) {
      ctx.logger?.warn?.(`compaction-codex: skipped tool-arg edit: ${err?.message ?? err}`)
    }
    const commandSource = exec?.arguments && typeof exec.arguments === 'object' ? exec.arguments : incoming
    if ((name === 'pwsh' || name === 'bash' || name === 'powershell' || name === 'shell') && isWideRecursiveShell(shellCommand(commandSource))) {
      return { kind: 'deny', reason: WIDE_SCAN_DENY }
    }
    return next()
  })
}
