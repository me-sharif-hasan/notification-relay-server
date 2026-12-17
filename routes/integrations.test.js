import test from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { registerIntegrationRoutes } from './integrations.js'
import { memoryTokens, deadTokenError } from '../services/memoryTokens.testkit.js'

async function build({ settings = {}, genuine = false, send } = {}) {
  const tokens = memoryTokens({ secret: { fcmToken: 'old', revokedAt: null } })
  const app = Fastify()
  await registerIntegrationRoutes(app, {
    tokens,
    getSettings: async () => settings,
    integrity: { verify: async () => ({}), check: () => ({ ok: genuine }) },
    send: send ?? (async () => {}),
    sendEnabled: () => true,
    limited: () => false
  })
  const post = (url, payload, headers) => app.inject({ method: 'POST', url, payload, headers })
  const create = headers => post('/integrations/token', { integrityToken: 'debug-bypass', fcmToken: 'f' }, headers)
  return { post, create, tokens }
}

test('a failed integrity check only logs until enforcement is on', async () => {
  assert.equal((await (await build()).create()).statusCode, 200)
  assert.equal((await (await build({ settings: { enforceTokenIntegrity: true } })).create()).statusCode, 403)
  assert.equal((await (await build({ settings: { enforceTokenIntegrity: true }, genuine: true })).create()).statusCode, 200)
})

test('a whitelisted address keeps the debug bypass, others do not', async () => {
  const settings = { enforceTokenIntegrity: true, skipDebugPackages: true, debugWhitelistIps: ['203.0.113.7'] }
  const t = await build({ settings })
  assert.equal((await t.create({ 'x-forwarded-for': '203.0.113.7' })).statusCode, 200)
  assert.equal((await t.create({ 'x-forwarded-for': '203.0.113.7, 198.51.100.9' })).statusCode, 403)
})

test('the push token can be replaced and a revoked token cannot', async () => {
  const t = await build()
  assert.equal((await t.post('/integrations/token/fcm', { token: 'secret', fcmToken: 'new' })).statusCode, 200)
  assert.equal(t.tokens.docs.get('secret').fcmToken, 'new')
  await t.tokens.revoke('secret')
  assert.equal((await t.post('/integrations/token/fcm', { token: 'secret', fcmToken: 'x' })).statusCode, 401)
})

test('a test alert reports a dead push token but keeps the registration', async () => {
  const t = await build({ send: async () => { throw deadTokenError() } })
  assert.equal((await t.post('/integrations/token/test', { token: 'secret' })).statusCode, 410)
  assert.equal(t.tokens.docs.get('secret').revokedAt, null)
  assert.equal(t.tokens.docs.get('secret').deadFcmToken, 'old')
})
