// Rummet: alla mobiler skickar och lyssnar på samma ämne hos flera publika
// MQTT-mäklare samtidigt, så spelet tål att en av dem ligger nere.

import { MqttClient } from './mqtt.js'

// Den sista går på standardporten 443 och når fram även på nät som spärrar
// ovanliga portar. Dess inloggning är publik och ingen hemlighet.
export const BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  { url: 'wss://public.cloud.shiftr.io/', username: 'public', password: 'public' }
]

export class Room {
  constructor ({ topic, brokers = BROKERS, makeClient = (o) => new MqttClient(o), onMessage, onStatus = () => {} }) {
    Object.assign(this, { topic, makeClient, onMessage, onStatus })
    this.brokers = brokers.map((b) => (typeof b === 'string' ? { url: b } : b))
    this.clients = []
    this.connected = false
    this.paused = false
    this._open()
  }

  _open () {
    const up = new Set()
    const clients = []
    // Besked från anslutningar som stängts av pause() ska inte räknas.
    const live = () => this.clients === clients
    this.clients = clients
    for (const { url, username, password } of this.brokers) {
      const c = this.makeClient({
        url,
        username,
        password,
        clientId: 'bm' + Math.random().toString(36).slice(2, 12),
        onMessage: (topic, payload) => {
          if (live() && topic === this.topic) this.onMessage(payload)
        },
        onStatus: (isUp) => {
          if (!live()) return
          if (isUp) up.add(url)
          else up.delete(url)
          this._set(up.size > 0)
        }
      })
      c.subscribe(this.topic)
      clients.push(c)
    }
  }

  _set (now) {
    if (now === this.connected) return
    this.connected = now
    this.onStatus(now)
  }

  send (payload) {
    let sent = false
    for (const c of this.clients) sent = c.publish(this.topic, payload) || sent
    return sent
  }

  pause () {
    if (this.paused) return
    this.paused = true
    const old = this.clients
    this.clients = []
    for (const c of old) c.close()
    this._set(false)
  }

  resume () {
    if (!this.paused) return
    this.paused = false
    this._open()
  }

  probe () {
    for (const c of this.clients) c.probe()
  }

  diag () {
    return this.clients.map((c, i) => ({ server: new URL(this.brokers[i].url).hostname, ...c.diag() }))
  }
}
