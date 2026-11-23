// The market card and the auto-compact line both depend on this file's shape.
// Run with plain Node: node test/patch-shape.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const patch = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
const presence = readFileSync(new URL('../presence.js', import.meta.url), 'utf8')
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

assert.equal(patch.match(/autoCompactTokenLimit: 400000/g)?.length, 4)
assert.match(patch, /- insert:\r?\n\s+- id: dsh-compaction-codex-presence\r?\n\s+name: dsh-compaction-codex\/presence/)
assert.match(presence, /export function apply\(\) \{\}/)
assert.equal(manifest.exports['./presence'], './presence.js')
console.log('ok patch-shape')
