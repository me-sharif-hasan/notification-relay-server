export function memoryTokens(initial = {}) {
  const docs = new Map(Object.entries(initial))
  return {
    docs,
    read: async token => docs.get(token) ?? null,
    create: async (token, data) => { docs.set(token, { ...data, revokedAt: null }) },
    update: async (token, patch) => { Object.assign(docs.get(token), patch) },
    revoke: async token => { docs.get(token).revokedAt = new Date() },
    markSeen: async () => {},
    markMuted: async () => {},
    markDelivered: async token => { docs.get(token).lastDeliveredAt = new Date() }
  }
}

export const deadTokenError = () => Object.assign(new Error('NotRegistered'), { code: 'messaging/registration-token-not-registered' })
