import { test } from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { registerAuthRoutes } from './auth.js'

async function login(body, { settings = {}, ip = '203.0.113.7', verdictOk = true } = {}) {
  const app = Fastify()
  const signed = []
  let verified = 0
  await registerAuthRoutes(app, {
    getSettings: async () => settings,
    verify: async () => { verified += 1; return {} },
    check: () => ({ ok: verdictOk, appRecognition: verdictOk ? 'PLAY_RECOGNIZED' : 'UNEVALUATED' }),
    sign: claims => { signed.push(claims); return 'jwt' }
  })
  const reply = await app.inject({
    method: 'POST', url: '/api/auth/integrity-token', remoteAddress: ip,
    payload: { integrityToken: 'i', packageName: 'com.example.app', ...body }
  })
  return { status: reply.statusCode, body: reply.json(), claims: signed[0], verified }
}

const bypass = { skipDebugPackages: true, debugWhitelistIps: ['203.0.113.7'] }

test('a purchase token never widens a login', async () => {
  for (const tokens of [{}, { iapPurchaseToken: 'junk' }, { subscriptionPurchaseToken: 'junk' }]) {
    const { status, body, claims } = await login({ deviceId: 'd1', ...tokens })
    assert.equal(status, 200)
    assert.deepEqual([claims.scope, claims.plan, claims.sub], ['support', 'free', 'd1'])
    assert.deepEqual([body.plan, body.offerToken], ['free', null])
  }
})

test('the debug bypass needs a whitelisted address', async () => {
  const debug = { packageName: 'com.example.app.debug' }
  const allowed = await login(debug, { settings: bypass })
  assert.equal(allowed.verified, 0)
  assert.equal(allowed.claims.scope, 'support')

  const stranger = await login(debug, { settings: bypass, ip: '198.51.100.9', verdictOk: false })
  assert.equal(stranger.verified, 1)
  assert.equal(stranger.status, 400)
})

test('a failed integrity check gets no login', async () => {
  const { status, claims } = await login({}, { verdictOk: false })
  assert.equal(status, 400)
  assert.equal(claims, undefined)
})
