import assert from 'node:assert/strict'
import {
  apply,
  commitArgEdits,
  isFatalProviderFailure,
  isWideRecursiveShell,
  noteSubagentArgs,
  shouldDropEscalation,
  wrapBrowserAwait,
} from '../presence.js'

assert.equal(isFatalProviderFailure({ message: '400 include_not_supported' }), true)
assert.equal(isFatalProviderFailure({ message: 'No API key for provider: aly-ds' }), true)
assert.equal(isFatalProviderFailure({ message: '404 no Route matched' }), true)
assert.equal(isFatalProviderFailure({ message: 'Connection error.' }), false)

assert.equal(shouldDropEscalation('workspace-write', 'danger-full-access'), true)
assert.equal(shouldDropEscalation('danger-full-access', 'workspace-write'), false)
assert.equal(shouldDropEscalation('workspace-write', 'read-only'), false)
assert.equal(shouldDropEscalation('workspace-write', undefined), false)

assert.equal(wrapBrowserAwait('document.title'), 'document.title')
assert.match(wrapBrowserAwait('await document.title'), /^\(async \(\) => \{/)
assert.equal(wrapBrowserAwait('(async () => await document.title)()'), '(async () => await document.title)()')

assert.equal(isWideRecursiveShell("Get-ChildItem -Path 'D:\\code' -Recurse"), true)
assert.equal(isWideRecursiveShell('Get-ChildItem D:\\workSpace -Recurse'), true)
assert.equal(isWideRecursiveShell('Get-ChildItem D:\\code\\ms-order -Recurse'), false)
assert.equal(isWideRecursiveShell('rg -n foo D:\\code'), false)

const args = { prompt: '修这一页' }
assert.equal(noteSubagentArgs(args), true)
assert.equal(noteSubagentArgs(args), false)
assert.match(args.prompt, /不要再全量重读公共组件/)

const frozenExec = {
  name: 'browser_execute',
  arguments: Object.freeze({ script: 'await document.title' }),
}
assert.equal(commitArgEdits(frozenExec, (args) => {
  args.script = wrapBrowserAwait(args.script)
}), true)
assert.match(frozenExec.arguments.script, /^\(async \(\) => \{/)

const locked = {}
Object.defineProperty(locked, 'arguments', {
  value: Object.freeze({ script: 'await document.title' }),
  writable: false,
})
assert.equal(commitArgEdits(locked, (args) => {
  args.script = wrapBrowserAwait(args.script)
}), false)
assert.equal(locked.arguments.script, 'await document.title')

const handlers = new Map()
apply({ on(event, fn) { handlers.set(event, fn) } })
const live = {
  name: 'browser_execute',
  arguments: Object.freeze({ script: 'await document.title' }),
}
let continued = false
const verdict = await handlers.get('tools/pre-execute')(live, async () => {
  continued = true
  return 'next'
})
assert.equal(continued, true)
assert.equal(verdict, 'next')
assert.match(live.arguments.script, /^\(async \(\) => \{/)

const wide = { name: 'pwsh', arguments: Object.freeze({ command: "Get-ChildItem -Path 'D:\\code' -Recurse" }) }
const denied = await handlers.get('tools/pre-execute')(wide, async () => 'next')
assert.equal(denied.kind, 'deny')

console.log('ok presence')
