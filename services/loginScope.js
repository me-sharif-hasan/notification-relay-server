export const SUPPORT_SCOPE = 'support'

// A login without a purchase reaches support and push registration only.
export function restrictedClaims(sub) {
  return { sub, plan: 'free', scope: SUPPORT_SCOPE }
}
