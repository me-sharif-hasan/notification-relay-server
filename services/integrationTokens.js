import { admin, db } from '../firebase.js'

const collection = () => db.collection('integrationTokens')
const now = () => admin.firestore.FieldValue.serverTimestamp()
const increment = () => admin.firestore.FieldValue.increment(1)

export const integrationTokens = {
  async read(token) {
    const doc = await collection().doc(token).get()
    return doc.exists ? doc.data() : null
  },
  create: (token, { fcmToken, packageName }) => collection().doc(token).set({
    fcmToken,
    createdAt: now(),
    revokedAt: null,
    lastSeenAt: null,
    ...(packageName ? { packageName } : {})
  }),
  update: (token, patch) => collection().doc(token).update(patch),
  revoke: token => collection().doc(token).update({ revokedAt: now() }),
  markSeen: token => collection().doc(token).update({ lastSeenAt: now(), hitCount: increment() }),
  markMuted: token => collection().doc(token).update({ mutedHitCount: increment(), lastMutedAt: now() }),
  markDelivered: token => collection().doc(token).update({ lastDeliveredAt: now() })
}
