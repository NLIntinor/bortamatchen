import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newRoom, parseLink, makeLink, openKey, seal, unseal } from '../js/crypt.js'

test('en inbjudningslänk går att läsa tillbaka', () => {
  const r = newRoom()
  assert.deepEqual(parseLink(makeLink('https://x.se/bil/?a=1#gammalt', r)), r)
  assert.ok(new URL(makeLink('https://x.se/bil/', r)).hash.includes(r.key), 'nyckeln ska ligga i #-delen som aldrig skickas till webbservern')
})

test('trasiga länkar ger null', () => {
  for (const bad of ['', 'hej', 'https://x.se/', 'https://x.se/#r=abc', 'https://x.se/#r=ABCDEFGH.kort', null]) assert.equal(parseLink(bad), null)
})

test('innehållet är krypterat och går att öppna med rätt nyckel', async () => {
  const r = newRoom()
  const k = await openKey(r.key)
  const box = await seal(k, { hej: 'Åsa 🏑' })
  assert.equal(typeof box, 'string')
  assert.ok(!box.includes('hej'))
  assert.deepEqual(await unseal(k, box), { hej: 'Åsa 🏑' })
  assert.notEqual(box, await seal(k, { hej: 'Åsa 🏑' }))
})

test('fel nyckel eller skräp ger null i stället för fel', async () => {
  const k = await openKey(newRoom().key)
  const other = await openKey(newRoom().key)
  assert.equal(await unseal(other, await seal(k, { a: 1 })), null)
  assert.equal(await unseal(k, 'inte base64 %%%'), null)
  assert.equal(await unseal(k, ''), null)
})

test('stora meddelanden klaras', async () => {
  const k = await openKey(newRoom().key)
  const big = { t: 'x'.repeat(300000) }
  assert.deepEqual(await unseal(k, await seal(k, big)), big)
})
