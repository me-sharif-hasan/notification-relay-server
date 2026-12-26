import { createHash } from 'crypto'
import { buildAlertData } from '../alertPayload.js'
import { databaseNotification, databaseSummary } from './databaseAlerts.js'

const LABELS = { cpu: 'CPU', mem: 'Memory', disk: 'Disk' }
const labelOf = metric => LABELS[metric] ?? metric

export const burstKey = (token, { server_name, host }) => `${token}\n${server_name || host || ''}`

const numeric = value => (Number.isFinite(Number(value)) ? Number(value) : -Infinity)
const outranks = (a, b) => (a.level === 'crit') !== (b.level === 'crit')
  ? a.level === 'crit'
  : numeric(a.value) > numeric(b.value)

function peaksByMetric(alerts) {
  const peaks = new Map()
  for (const alert of alerts) {
    const peak = peaks.get(alert.metric)
    if (!peak || outranks(alert, peak)) peaks.set(alert.metric, alert)
  }
  return [...peaks.values()].sort((a, b) => (outranks(a, b) ? -1 : outranks(b, a) ? 1 : 0))
}

function notificationFor(alerts) {
  const peaks = peaksByMetric(alerts)
  const worst = peaks[0]
  const icon = worst.level === 'crit' ? '🔴' : '⚠️'
  const severity = worst.level === 'crit' ? 'Critical' : 'Warning'
  const database = databaseNotification(icon, peaks, alerts.length)
  if (database) return database
  if (alerts.length === 1) {
    return { title: `${icon} ${labelOf(worst.metric)} ${severity} — ${worst.host}`, body: `${labelOf(worst.metric)} at ${worst.value}%` }
  }
  const body = peaks.map(a => databaseSummary(a) ?? `${labelOf(a.metric)} peak ${a.value}%`).join(', ')
  return { title: `${icon} ${alerts.length} alerts — ${worst.host}`, body }
}

export function buildAlertMessage(fcmToken, token, alerts) {
  const worst = peaksByMetric(alerts)[0]
  // One slot per server and severity, so a later warning never hides a critical one.
  const slot = `${burstKey(token, worst)}\n${worst.level === 'crit' ? 'crit' : 'warn'}`
  const tag = createHash('sha256').update(slot).digest('hex').slice(0, 32)
  return {
    token: fcmToken,
    notification: notificationFor(alerts),
    data: buildAlertData(worst, token),
    android: {
      priority: 'high',
      collapseKey: tag,
      notification: { channel_id: 'monitor_alerts', tag }
    }
  }
}

export const isDeadPushToken = err => err?.code === 'messaging/registration-token-not-registered'

// Pausing, not revoking: the app can point the same registration at its new push token.
export const hasDeadPushToken = doc => !!doc.deadFcmToken && doc.deadFcmToken === doc.fcmToken
