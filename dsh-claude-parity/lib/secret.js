/**
 * Secret-path read denial for secrets/** and config/credentials.json.
 * .env / .env.* are intentionally readable.
 */

const READ_TOOLS = new Set(['read', 'read_image', 'grep', 'glob'])
const SHELL_TOOLS = new Set(['bash', 'pwsh'])
const PATH_KEYS = ['file_path', 'path', 'directory', 'cwd']
const RULES = 'secrets/**、config/credentials.json'

export function isSecretPath(input) {
  if (typeof input !== 'string' || input.trim().length === 0) return false
  const normalized = input.replace(/\\/g, '/').replace(/^\.\//, '')
  const parts = normalized.split('/').filter((part) => part.length > 0 && part !== '.')
  const base = parts[parts.length - 1] ?? ''
  if (parts.includes('secrets')) return true
  if (parts.length >= 2 && parts[parts.length - 2] === 'config' && base === 'credentials.json') return true
  return false
}

export function commandMentionsSecret(command) {
  if (typeof command !== 'string' || command.length === 0) return false
  const text = command.replace(/\\/g, '/')
  if (/(^|[\s"'`=:(])secrets\//.test(text)) return true
  if (/config\/credentials\.json/.test(text)) return true
  return false
}

function globPatternIsSecret(pattern) {
  if (typeof pattern !== 'string') return false
  return isSecretPath(pattern.replace(/\*/g, 'x'))
}

/** A denial string, or undefined when the call may proceed. */
export function denialReason(name, args) {
  if (SHELL_TOOLS.has(name)) {
    for (const key of ['command', 'script', 'cmd']) {
      const value = args?.[key]
      if (typeof value === 'string' && commandMentionsSecret(value)) {
        return `拒绝读取密钥文件（命令提到了受保护路径）。规则：${RULES}。`
      }
    }
    return undefined
  }
  if (!READ_TOOLS.has(name) || args === null || typeof args !== 'object') return undefined
  for (const key of PATH_KEYS) {
    const value = args[key]
    if (typeof value === 'string' && isSecretPath(value)) {
      return `拒绝读取密钥文件：${value}。规则：${RULES}。`
    }
  }
  if (name === 'glob' && globPatternIsSecret(args.pattern)) {
    return `拒绝枚举密钥文件：${args.pattern}。规则：${RULES}。`
  }
  return undefined
}