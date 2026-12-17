const MAX_HELD = 100

const realTimers = {
  set: (fn, ms) => setTimeout(fn, ms).unref(),
  clear: handle => clearTimeout(handle)
}

// Spaces out repeated alerts per key. `send(alerts)` receives one or more alerts to deliver as one message.
export function createBurstController({ now = Date.now, timers = realTimers, onFlushError = () => {} } = {}) {
  const states = new Map()

  function drop(key) {
    const state = states.get(key)
    if (state) timers.clear(state.timer)
    states.delete(key)
  }

  function arm(key, state, options) {
    const wait = options.waitsMs[Math.min(state.step, options.waitsMs.length - 1)]
    timers.clear(state.timer)
    state.timer = timers.set(() => flush(key, state, options), wait)
  }

  async function flush(key, state, options) {
    if (states.get(key) !== state) return
    // A burst that already went quiet is over; its leftovers would arrive stale.
    if (now() - state.lastReceivedAt > options.quietMs || state.held.length === 0) return drop(key)
    const held = state.held
    state.held = []
    state.step += 1
    arm(key, state, options)
    try {
      await state.send(held)
    } catch (err) {
      state.held = held.concat(state.held).slice(-MAX_HELD)
      onFlushError(err, key)
    }
  }

  async function submit(key, alert, send, options) {
    if (!options.enabled) {
      drop(key)
      await send([alert])
      return { held: false }
    }
    let state = states.get(key)
    if (state && now() - state.lastReceivedAt > options.quietMs) {
      drop(key)
      state = undefined
    }
    const critical = alert.level === 'crit'
    if (state) {
      state.lastReceivedAt = now()
      state.send = send
      state.held.push(alert)
      if (!critical || state.sentCritical) return { held: true }
      const pending = state.held
      state.held = []
      state.sentCritical = true
      arm(key, state, options)
      try {
        await send(pending)
      } catch (err) {
        // The caller retries this alert, so only the ones held before it are put back.
        state.sentCritical = false
        state.held = pending.slice(0, -1).concat(state.held)
        throw err
      }
      return { held: false }
    }
    state = { held: [], step: 0, sentCritical: critical, lastReceivedAt: now(), send, timer: null }
    states.set(key, state)
    arm(key, state, options)
    try {
      await send([alert])
    } catch (err) {
      drop(key)
      throw err
    }
    return { held: false }
  }

  return { submit, drop, size: () => states.size }
}
