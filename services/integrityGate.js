import { getEnv } from '../config.js'

const PRIVATE = /^(::1$|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::ffff:(127|10)\.)/

// Forwarded headers are believed only when the direct peer is a local proxy.
export function clientIp(request) {
  const peer = request.socket?.remoteAddress ?? request.ip ?? ''
  if (!PRIVATE.test(peer)) return peer
  const forwarded = request.headers['cf-connecting-ip'] ?? request.headers['x-forwarded-for']?.split(',').pop()
  return forwarded?.trim() || peer
}

export function isWhitelisted(ip, settings) {
  return !!settings.skipDebugPackages && (settings.debugWhitelistIps ?? []).includes(ip)
}

export async function checkIntegrity({ integrityToken, packageName }, { verify, check }) {
  try {
    const verdict = await verify(integrityToken, packageName || getEnv('GOOGLE_PLAY_PACKAGE_NAME'))
    const result = check(verdict)
    return { ok: result.ok, reason: result.ok ? null : result.appRecognition ?? 'failed' }
  } catch (err) {
    return { ok: false, reason: err.message }
  }
}
