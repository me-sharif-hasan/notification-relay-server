import test from 'node:test'
import assert from 'node:assert/strict'
import Fastify from 'fastify'
import { requireJwt, requireSupportJwt } from './requireJwt.js'
import { restrictedClaims } from '../services/loginScope.js'
import { signJwt } from '../auth/jwt.js'

process.env.JWT_SECRET = 'test-secret'

test('a restricted login reaches support routes and nothing else', async () => {
  const app = Fastify()
  app.get('/chat', { preHandler: requireJwt }, async () => ({ ok: true }))
  app.get('/support', { preHandler: requireSupportJwt }, async () => ({ ok: true }))
  const get = (url, claims) => app.inject({ url, headers: { authorization: `Bearer ${signJwt(claims, 'test-secret')}` } })
  assert.equal((await get('/support', restrictedClaims('r1'))).statusCode, 200)
  assert.equal((await get('/chat', restrictedClaims('r1'))).statusCode, 403)
  assert.equal((await get('/chat', { sub: 'device', plan: 'free' })).statusCode, 200)
})
