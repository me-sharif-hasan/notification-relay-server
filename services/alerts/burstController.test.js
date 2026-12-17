import test from 'node:test'
import assert from 'node:assert/strict'
import { createBurstController } from './burstController.js'
import { burstOptions } from './burstSettings.js'

const MIN = 60_000

function setup(settings = {}) {
  let now = 0
  const pending = new Set()
  const timers = {
    set: (fn, ms) => { const t = { fn, at: now + ms }; pending.add(t); return t },
    clear: t => pending.delete(t)
  }
  const sent = []
  const controller = createBurstController({ now: () => now, timers })
  const options = burstOptions(settings)
  async function advanceTo(minute) {
    const target = minute * MIN
    for (;;) {
      const due = [...pending].filter(t => t.at <= target).sort((a, b) => a.at - b.at)[0]
      if (!due) break
      pending.delete(due)
      now = due.at
      await due.fn()
    }
    now = target
  }
  const submit = (level = 'warn', value = 80, key = 'a', send) => controller.submit(
    key, { metric: 'cpu', level, value },
    send ?? (async alerts => { sent.push({ minute: now / MIN, key, values: alerts.map(a => a.value) }) }),
    options)
  return { sent, submit, advanceTo, controller }
}

async function steadyHigh(t, minutes, every = 4) {
  for (let m = 0; m <= minutes; m += every) {
    await t.advanceTo(m)
    await t.submit('warn', m)
  }
}

test('the first alert goes at once and the next five minutes are combined', async () => {
  const t = setup()
  await t.submit('warn', 81)
  await t.advanceTo(1)
  await t.submit('warn', 82)
  await t.advanceTo(3)
  await t.submit('warn', 83)
  assert.equal(t.sent.length, 1)
  await t.advanceTo(5)
  assert.deepEqual(t.sent[1], { minute: 5, key: 'a', values: [82, 83] })
})

test('a metric that stays high slows to 15 minutes, an hour, then every six hours', async () => {
  const t = setup()
  await steadyHigh(t, 800)
  assert.deepEqual(t.sent.map(s => s.minute), [0, 5, 20, 80, 440, 800])
})

test('warning turning critical skips the wait once', async () => {
  const t = setup()
  await t.submit('warn', 81)
  await t.advanceTo(1)
  await t.submit('crit', 97)
  assert.deepEqual(t.sent.map(s => s.minute), [0, 1])
  await t.advanceTo(2)
  assert.equal((await t.submit('crit', 98)).held, true)
  assert.equal(t.sent.length, 2)
})

test('fifteen quiet minutes start the schedule again and stale alerts are not sent', async () => {
  const t = setup()
  await steadyHigh(t, 24)
  const before = t.sent.length
  await t.advanceTo(400)
  assert.equal(t.sent.length, before)
  assert.equal(t.controller.size(), 0)
  await t.submit('warn', 90)
  assert.deepEqual(t.sent.at(-1), { minute: 400, key: 'a', values: [90] })
})

test('two servers on one token do not delay each other', async () => {
  const t = setup()
  await t.submit('warn', 81, 'a')
  await t.submit('warn', 82, 'b')
  assert.deepEqual(t.sent.map(s => s.key), ['a', 'b'])
})

test('a failed first send is not remembered, so the agent retry goes out', async () => {
  const t = setup()
  await assert.rejects(t.submit('warn', 81, 'a', async () => { throw new Error('fcm down') }))
  assert.equal((await t.submit('warn', 81)).held, false)
  assert.equal(t.sent.length, 1)
})

test('burst control can be switched off', async () => {
  const t = setup({ alertBurstControl: false })
  await t.submit('warn', 81)
  await t.submit('warn', 82)
  assert.equal(t.sent.length, 2)
})

test('bad timing settings fall back to the defaults', () => {
  const options = burstOptions({ alertBurstMinutes: [0, -1], alertQuietMinutes: 'x' })
  assert.deepEqual(options.waitsMs.map(ms => ms / MIN), [5, 15, 60, 360])
  assert.equal(options.quietMs, 15 * MIN)
})

test('a failed escalation is not remembered, so the agent retry goes out', async () => {
  const t = setup()
  await t.submit('warn', 81)
  await assert.rejects(t.submit('crit', 97, 'a', async () => { throw new Error('fcm down') }))
  assert.equal((await t.submit('crit', 97)).held, false)
  assert.deepEqual(t.sent.at(-1).values, [97])
})

test('held alerts survive a failed delayed send', async () => {
  const t = setup()
  let failing = false
  const send = async alerts => {
    if (failing) throw new Error('fcm down')
    t.sent.push({ values: alerts.map(a => a.value) })
  }
  await t.submit('warn', 81, 'a', send)
  await t.advanceTo(1)
  await t.submit('warn', 82, 'a', send)
  failing = true
  await t.advanceTo(5)
  failing = false
  await t.advanceTo(10)
  await t.submit('warn', 83, 'a', send)
  await t.advanceTo(20)
  assert.deepEqual(t.sent.at(-1).values, [82, 83])
})
