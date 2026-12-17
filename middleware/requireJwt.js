import { verifyJwt } from '../auth/jwt.js'
import { getEnv } from '../config.js'
import { SUPPORT_SCOPE } from '../services/loginScope.js'

async function authenticate(request, reply, { allowSupportScope }) {
  const auth = request.headers.authorization
  if (!auth?.startsWith('Bearer ')) {
    return reply.code(401).send({ success: false, error: 'Missing Bearer token' })
  }
  try {
    request.jwtPayload = verifyJwt(auth.slice(7), getEnv('JWT_SECRET'))
  } catch (err) {
    request.log.warn({ jwtError: err.name, jwtMessage: err.message }, 'JWT verification failed')
    return reply.code(401).send({ success: false, error: 'Invalid or expired token' })
  }
  if (request.jwtPayload.scope === SUPPORT_SCOPE && !allowSupportScope) {
    return reply.code(403).send({ success: false, error: 'restricted_login' })
  }
}

export const requireJwt = (request, reply) => authenticate(request, reply, { allowSupportScope: false })

export const requireSupportJwt = (request, reply) => authenticate(request, reply, { allowSupportScope: true })
