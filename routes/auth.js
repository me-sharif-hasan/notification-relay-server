import { randomUUID } from 'crypto'
import { getEnv } from '../config.js'
import { restrictedClaims } from '../services/loginScope.js'
import { clientIp, isWhitelisted } from '../services/integrityGate.js'

export async function registerAuthRoutes(app, { getSettings, verify, check, sign }) {
  // Purchases are the lab server's business: purchase tokens from older apps are ignored here.
  app.post('/api/auth/integrity-token', async (request, reply) => {
    const { integrityToken, packageName, deviceId } = request.body ?? {}

    if (!integrityToken || !packageName) {
      return reply.code(400).send({ success: false, error: 'integrityToken and packageName are required' })
    }

    const bypassed = packageName.endsWith('.debug') && isWhitelisted(clientIp(request), await getSettings())
    let appRecognition = 'DEBUG_BYPASS'
    if (!bypassed) {
      let verdict
      try {
        verdict = await verify(integrityToken, packageName)
      } catch (err) {
        app.log.error(err, 'play integrity verify failed')
        return reply.code(500).send({ success: false, error: err.message })
      }
      const result = check(verdict)
      if (!result.ok) {
        return reply.code(400).send({ success: false, error: 'integrity_failed', verdict: result.appRecognition })
      }
      appRecognition = result.appRecognition
    }

    const sub = deviceId ?? `restricted:${randomUUID()}`
    const token = sign({ ...restrictedClaims(sub), deviceId, appRecognition })
    app.log.info({ packageName, deviceId, appRecognition, action: 'jwt_issued_restricted' })
    return { success: true, token, expiresIn: 900, plan: 'free', offerToken: null }
  })
}

export async function authRoutes(app) {
  const { verifyIntegrityToken, checkVerdicts } = await import('../auth/integrity.js')
  const { signJwt } = await import('../auth/jwt.js')
  const { getSettings } = await import('../services/settings.js')
  await registerAuthRoutes(app, {
    getSettings,
    verify: verifyIntegrityToken,
    check: checkVerdicts,
    sign: claims => signJwt(claims, getEnv('JWT_SECRET'))
  })
}
