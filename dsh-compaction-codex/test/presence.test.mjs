import assert from 'node:assert/strict'
import {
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

console.log('ok presence')
