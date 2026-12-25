import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Room } from '../js/net.js'

function setup () {
  const cs = []
  const got = []
  const status = []
  const room = new Room({
    topic: 't/1',
    brokers: ['wss://a', { url: 'wss://b', username: 'u', password: 'p' }],
    makeClient: (o) => {
      const c = { ...o, up: false, subs: [], out: [], closed: false, subscribe: (t) => c.subs.push(t), publish: (t, p) => c.up && !!c.out.push([t, p]), close: () => { c.closed = true }, probe () {}, diag: () => ({ up: c.up }), set: (u) => { c.up = u; o.onStatus(u) } }
      cs.push(c)
      return c
    },
    onMessage: (p) => got.push(p),
    onStatus: (u) => status.push(u)
  })
  return { cs, got, status, room }
}

test('skickar via alla mäklare som är uppe och lyssnar på rummets ämne', () => {
  const { cs, got, room } = setup()
  assert.equal(room.send('x'), false)
  cs[1].set(true)
  assert.equal(room.send('x'), true)
  assert.deepEqual(cs[1].out, [['t/1', 'x']])
  cs[1].onMessage('t/1', 'hej')
  cs[1].onMessage('annat', 'nej')
  assert.deepEqual(got, ['hej'])
})

test('status meddelas vid varje ny anslutning så att vi kan synka', () => {
  const { cs, status } = setup()
  cs[0].set(true)
  cs[0].set(false)
  cs[0].set(true)
  assert.deepEqual(status, [true, false, true])
})

test('paus stänger allt och resume öppnar nytt; gamla anslutningar räknas inte', () => {
  const { cs, room, status } = setup()
  cs[0].set(true)
  room.pause()
  assert.ok(cs[0].closed && cs[1].closed)
  cs[1].set(true)
  assert.deepEqual(status, [true, false])
  room.resume()
  assert.equal(cs.length, 4)
})
