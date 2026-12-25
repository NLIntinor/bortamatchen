import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { esc, fmt, slotLabels, syncText, parseNumber, freeEmoji, badge, restartWord } from '../js/uilogic.js'

test('esc skyddar mot HTML i namn och texter', () => {
  assert.equal(esc('<b a="1">\'&'), '&lt;b a=&quot;1&quot;&gt;&#39;&amp;')
  assert.equal(esc(null), '')
})
test('fmt grupperar tusental', () => assert.equal(fmt(1000000), '1\u00a0000\u00a0000'))
test('en etikett per lucka i tidslinjen', () => {
  assert.deepEqual(slotLabels([{ year: 1900 }, { year: 1950 }]), ['Före 1900', 'Mellan 1900 och 1950', 'Efter 1950'])
})
test('synkläget säger vad som gäller utan att skrämmas', () => {
  assert.match(syncText({ up: false, waiting: 0 }), /spela vidare/i)
  assert.match(syncText({ up: false, waiting: 3 }), /3/)
  assert.match(syncText({ up: true, waiting: 2 }), /2/)
  assert.match(syncText({ up: true, waiting: 0 }), /ikapp/i)
})
test('tal får skrivas med mellanslag men måste vara hela och positiva', () => {
  assert.equal(parseNumber('1 867'), 1867)
  assert.equal(parseNumber('12\u00a0000'), 12000)
  for (const bad of ['', 'abc', '-3', '1.5', '1e5']) assert.equal(parseNumber(bad), null, bad)
})
test('service workern sparar bara den egna sidan', () => {
  const sw = readFileSync('src/sw.js', 'utf8')
  assert.match(sw, /__VERSION__/)
  assert.match(sw, /mode !== 'navigate'/)
})
test('förvald figur är en som ingen annan bil har', () => {
  assert.equal(freeEmoji(['a', 'b', 'c'], ['a']), 'b')
  assert.equal(freeEmoji(['a', 'b'], ['a', 'b']), 'a')
})
test('antalet osända visas bara utan täckning', () => {
  assert.equal(badge({ up: true, waiting: 9 }), '')
  assert.equal(badge({ up: false, waiting: 9 }), '9')
  assert.equal(badge({ up: false, waiting: 0 }), '')
})
test('omstart kräver att man skriver exakt rätt ord', () => {
  for (const ok of ['starta om', ' Starta  OM ']) assert.equal(restartWord(ok), true, ok)
  for (const no of ['', 'starta', 'startaom', 'starta om nu', 'ja', null]) assert.equal(restartWord(no), false, String(no))
})
