import { getEnv } from '../config.js'
import { isRateLimited } from '../services/rateLimitMemory.js'
import { muteStatus } from '../services/muteState.js'
import { tokenRef } from '../services/tokenRef.js'
import { burstOptions } from '../services/alerts/burstSettings.js'
import { createBurstController } from '../services/alerts/burstController.js'
import { buildAlertMessage, burstKey, hasDeadPushToken, isDeadPushToken } from '../services/alerts/alertMessage.js'

export async function registerAlertRoutes(app, { tokens, getSettings, send, sendEnabled, bursts, limited = isRateLimited }) {
  const controller = bursts ?? createBurstController({
    onFlushError: err => app.log.error({ err: err.message, action: 'alert_flush_failed' })
  })

  async function deliver(token, alerts) {
    const doc = await tokens.read(token)
    if (!doc || doc.revokedAt !== null || muteStatus(doc).muted || hasDeadPushToken(doc)) return
    if (!sendEnabled()) return
    try {
      await send(buildAlertMessage(doc.fcmToken, token, alerts))
    } catch (err) {
      if (!isDeadPushToken(err)) throw err
      await tokens.update(token, { deadFcmToken: doc.fcmToken })
      app.log.warn({ tokenRef: tokenRef(token), action: 'paused_dead_push_token' })
      return
    }
    await tokens.markDelivered(token)
  }

  // POST /alert — receive metric alert from VPS agent
  app.post('/alert', async (request, reply) => {
    const auth = request.headers.authorization
    if (!auth?.startsWith('Bearer ') || auth.length <= 7) {
      return reply.code(401).send({ error: 'Missing token' })
    }
    const token = auth.slice(7)
    if (limited(token)) return reply.code(429).send({ error: 'Rate limited' })

    const doc = await tokens.read(token)
    if (!doc || doc.revokedAt !== null) {
      return reply.code(401).send({ error: 'Invalid or revoked token' })
    }

    const { metric, level, value, host, timestamp, server_name } = request.body ?? {}
    const ref = tokenRef(token)
    await tokens.markSeen(token)

    if (muteStatus(doc).muted) {
      controller.drop(burstKey(token, { server_name, host }))
      await tokens.markMuted(token)
      app.log.info({ tokenRef: ref, metric, level, action: 'skipped_muted' })
      return { success: true, muted: true }
    }

    if (hasDeadPushToken(doc)) {
      controller.drop(burstKey(token, { server_name, host }))
      return { success: true, skipped: true }
    }

    const settings = await getSettings()
    if (settings.skipDebugPackages && doc.packageName?.endsWith('.debug')) {
      app.log.info({ tokenRef: ref, packageName: doc.packageName, action: 'skipped_debug' })
      return { success: true, skipped: true }
    }

    const alert = { metric, level, value, host, server_name, timestamp: timestamp ?? new Date().toISOString() }
    const outcome = await controller.submit(burstKey(token, alert), alert, alerts => deliver(token, alerts), burstOptions(settings))

    app.log.info({ tokenRef: ref, metric, level, value, host, timestamp, held: outcome.held })
    return outcome.held ? { success: true, held: true } : { success: true }
  })
}

export async function alertRoutes(app) {
  const { admin } = await import('../firebase.js')
  const { getSettings } = await import('../services/settings.js')
  const { integrationTokens } = await import('../services/integrationTokens.js')
  await registerAlertRoutes(app, {
    tokens: integrationTokens,
    getSettings,
    send: message => admin.messaging().send(message),
    sendEnabled: () => getEnv('SEND_FCM') === 'true'
  })
}
