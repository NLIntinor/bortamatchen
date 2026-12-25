import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseHeader, treeEntry } from '../publish.mjs'

test('parseHeader läser en rad "Namn: värde" och tål radslut', () => {
  assert.deepEqual(parseHeader('Authorization: Bearer abc:123\r\n'), ['Authorization', 'Bearer abc:123'])
  assert.deepEqual(parseHeader('\nAuthorization:token x\n'), ['Authorization', 'token x'])
})

test('parseHeader vägrar filer som inte är en ensam Authorization-rad, utan att avslöja innehållet', () => {
  for (const bad of ['', 'hemligt', 'X-Other: hemligt', 'Authorization: a\nAuthorization: b', 'Authorization: ']) {
    assert.throws(() => parseHeader(bad), (e) => !e.message.includes('hemligt'))
  }
})

test('treeEntry beskriver en vanlig fil för GitHubs träd-API', () => {
  assert.deepEqual(treeEntry('docs/index.html', 'abc123'), { path: 'docs/index.html', mode: '100644', type: 'blob', sha: 'abc123' })
})
