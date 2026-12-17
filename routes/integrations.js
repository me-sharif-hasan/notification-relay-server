import { createHash } from 'crypto'
import { getEnv } from '../config.js'
import { isRateLimited } from '../services/rateLimitMemory.js'
import { muteStatus, parseMuteRequest } from '../services/muteState.js'
import { tokenRef } from '../services/tokenRef.js'
import { checkIntegrity, clientIp, isWhitelisted } from '../services/integrityGate.js'
import { isDeadPushToken } from '../services/alerts/alertMessage.js'

const toIso = value => value?.toDate?.().toISOString() ?? null

export async function registerIntegrationRoutes(app, { tokens, getSettings, integrity, send, sendEnabled, limited = isRateLimited }) {
  // POST /integrations/token — create integration token
  app.post('/integrations/token', async (request, reply) => {
    const { integrityToken, fcmToken, packageName } = request.body ?? {}
    if (!integrityToken || !fcmToken) {
      return reply.code(400).send({ error: 'integrityToken and fcmToken are required' })
    }

    const settings = await getSettings()
    const ip = clientIp(request)
    if (!isWhitelisted(ip, settings)) {
      const report = result => {
        if (!result.ok) app.log.warn({ reason: result.reason, enforced: !!settings.enforceTokenIntegrity, action: 'token_integrity_failed' })
        return result
      }
      const checking = checkIntegrity({ integrityToken, packageName }, integrity).then(report)
      // Until enforcement is switched on this only observes, and never delays the app.
      if (settings.enforceTokenIntegrity && !(await checking).ok) {
        return reply.code(403).send({ error: 'integrity_failed' })
      }
    }

    const token = createHash('sha256').update(integrityToken + fcmToken).digest('hex')
    await tokens.create(token, { fcmToken, packageName })

    app.log.info({ tokenRef: tokenRef(token), packageName: packageName ?? null, action: 'created' })
    return { token, createdAt: new Date().toISOString() }
  })

  // DELETE /integrations/token — revoke a token
  app.delete('/integrations/token', async (request, reply) => {
    const { token } = request.body ?? {}
    if (!token) return reply.code(400).send({ error: 'token is required' })
    if (!(await tokens.read(token))) return reply.code(404).send({ error: 'Token not found' })
    await tokens.revoke(token)
    app.log.info({ tokenRef: tokenRef(token), action: 'revoked' })
    return { success: true }
  })

  // Resolves the token for the holder routes, or replies with the error.
  async function activeToken(request, reply, bucket = 'mute', max = 30) {
    const { token } = request.body ?? {}
    if (!token || typeof token !== 'string') {
      reply.code(400).send({ error: 'token is required' })
      return null
    }
    if (limited(`${bucket}:${token}`, max)) {
      reply.code(429).send({ error: 'Rate limited' })
      return null
    }
    const data = await tokens.read(token)
    if (!data) {
      reply.code(404).send({ error: 'Token not found' })
      return null
    }
    if (data.revokedAt !== null) {
      reply.code(401).send({ error: 'Invalid or revoked token' })
      return null
    }
    return { token, data }
  }

  const statusOf = data => ({ ...muteStatus(data), lastDeliveredAt: toIso(data.lastDeliveredAt) })

  // POST /integrations/token/status — mute state and last delivered alert
  app.post('/integrations/token/status', async (request, reply) => {
    const found = await activeToken(request, reply)
    if (!found) return
    return statusOf(found.data)
  })

  // POST /integrations/token/mute — mute alerts for { minutes } or { indefinite: true }
  app.post('/integrations/token/mute', async (request, reply) => {
    const found = await activeToken(request, reply)
    if (!found) return
    const parsed = parseMuteRequest(request.body)
    if (parsed.error) return reply.code(400).send({ error: parsed.error })
    const update = { mutedUntil: parsed.mutedUntil, mutedIndefinitely: parsed.mutedIndefinitely }
    await tokens.update(found.token, update)
    app.log.info({ tokenRef: tokenRef(found.token), action: 'muted', indefinite: parsed.mutedIndefinitely })
    return statusOf({ ...found.data, ...update })
  })

  // DELETE /integrations/token/mute — resume alerts
  app.delete('/integrations/token/mute', async (request, reply) => {
    const found = await activeToken(request, reply)
    if (!found) return
    const update = { mutedUntil: null, mutedIndefinitely: false }
    await tokens.update(found.token, update)
    app.log.info({ tokenRef: tokenRef(found.token), action: 'unmuted' })
    return statusOf({ ...found.data, ...update })
  })

  // POST /integrations/token/fcm — the app's push token changed
  app.post('/integrations/token/fcm', async (request, reply) => {
    const found = await activeToken(request, reply, 'fcm', 10)
    if (!found) return
    const { fcmToken } = request.body
    if (!fcmToken || typeof fcmToken !== 'string') return reply.code(400).send({ error: 'fcmToken is required' })
    if (fcmToken !== found.data.fcmToken) await tokens.update(found.token, { fcmToken })
    app.log.info({ tokenRef: tokenRef(found.token), action: 'fcm_updated' })
    return { success: true }
  })

  // POST /integrations/token/test — send a test alert now
  app.post('/integrations/token/test', async (request, reply) => {
    const found = await activeToken(request, reply, 'test', 3)
    if (!found) return
    if (!sendEnabled()) return reply.code(503).send({ error: 'Sending is disabled' })
    try {
      await send({
        token: found.data.fcmToken,
        notification: { title: 'ServerKit test alert', body: 'Alerts reach this phone.' },
        data: { type: 'test_alert' },
        android: { priority: 'high', notification: { channel_id: 'monitor_alerts' } }
      })
    } catch (err) {
      if (!isDeadPushToken(err)) throw err
      await tokens.update(found.token, { deadFcmToken: found.data.fcmToken })
      return reply.code(410).send({ error: 'Push destination is out of date' })
    }
    return { success: true }
  })
}

export async function integrationRoutes(app) {
  const { admin } = await import('../firebase.js')
  const { getSettings } = await import('../services/settings.js')
  const { integrationTokens } = await import('../services/integrationTokens.js')
  const { verifyIntegrityToken, checkVerdicts } = await import('../auth/integrity.js')
  await registerIntegrationRoutes(app, {
    tokens: integrationTokens,
    getSettings,
    integrity: { verify: verifyIntegrityToken, check: checkVerdicts },
    send: message => admin.messaging().send(message),
    sendEnabled: () => getEnv('SEND_FCM') === 'true'
  })
}
