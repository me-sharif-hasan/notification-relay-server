import test from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { registerAlertRoutes } from './alert.js'
import { memoryTokens, deadTokenError } from '../services/memoryTokens.testkit.js'

async function build({ send, settings = {} } = {}) {
  const tokens = memoryTokens({ secret: { fcmToken: 'fcm', revokedAt: null } })
  const sent = []
  const app = Fastify()
  await registerAlertRoutes(app, {
    tokens,
    getSettings: async () => settings,
    send: send ?? (async message => { sent.push(message) }),
    sendEnabled: () => true,
    limited: () => false
  })
  const alert = (body = {}) => app.inject({
    method: 'POST', url: '/alert', headers: { authorization: 'Bearer secret' },
    payload: { metric: 'cpu', level: 'warn', value: 85, host: 'h1', server_name: 's1', ...body }
  })
  return { alert, tokens, sent }
}

test('sends one tagged notification and holds the repeat', async () => {
  const t = await build()
  assert.deepEqual((await t.alert()).json(), { success: true })
  assert.deepEqual((await t.alert()).json(), { success: true, held: true })
  assert.equal(t.sent.length, 1)
  assert.ok(t.sent[0].android.notification.tag)
  assert.equal(t.sent[0].data.value, '85')
  assert.ok(t.tokens.docs.get('secret').lastDeliveredAt)
})

test('a dead push token pauses sending without revoking, until the app sends a new one', async () => {
  let dead = true
  const sent = []
  const t = await build({ send: async message => { if (dead) throw deadTokenError(); sent.push(message) } })
  assert.equal((await t.alert()).statusCode, 200)
  assert.equal(t.tokens.docs.get('secret').revokedAt, null)
  assert.equal((await t.alert()).json().skipped, true)
  dead = false
  t.tokens.docs.get('secret').fcmToken = 'fresh'
  assert.equal((await t.alert()).statusCode, 200)
  assert.equal(sent.length, 1)
})

test('a warning does not replace a critical notification', async () => {
  const t = await build({ settings: { alertBurstControl: false } })
  await t.alert({ level: 'crit', value: 99 })
  await t.alert()
  assert.notEqual(t.sent[0].android.notification.tag, t.sent[1].android.notification.tag)
})

test('any other send error keeps the token and lets the agent retry', async () => {
  const t = await build({ send: async () => { throw new Error('network') } })
  assert.equal((await t.alert()).statusCode, 500)
  assert.equal(t.tokens.docs.get('secret').revokedAt, null)
  assert.equal((await t.alert()).statusCode, 500)
})

test('a muted token sends nothing', async () => {
  const t = await build()
  t.tokens.docs.get('secret').mutedIndefinitely = true
  assert.equal((await t.alert()).json().muted, true)
  assert.equal(t.sent.length, 0)
})
