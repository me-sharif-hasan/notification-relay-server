import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAlertMessage } from './alertMessage.js'

const alert = (body = {}) => ({ metric: 'db_down', level: 'crit', value: 3, host: 'h1', server_name: 's1', timestamp: 't', ...body })
const notificationFor = (...alerts) => buildAlertMessage('fcm', 'token', alerts).notification

test('a database alert reads as a sentence with the server name', () => {
  assert.deepEqual(notificationFor(alert()), { title: '🔴 Database not answering - s1', body: 'Failed 3 checks in a row' })
  assert.equal(notificationFor(alert({ metric: 'db_backup', value: 0, server_name: '' })).title, '🔴 Database backup failed - h1')
})

test('a combined alert names database problems instead of showing percentages', () => {
  const { body } = notificationFor(alert(), alert({ metric: 'cpu', level: 'warn', value: 90 }))
  assert.equal(body, 'Database not answering, CPU peak 90%')
})

test('machine alerts are worded as before', () => {
  assert.equal(notificationFor(alert({ metric: 'mem', value: 91 })).body, 'Memory at 91%')
})
