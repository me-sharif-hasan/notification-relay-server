import { createHash } from 'crypto'

// Alert tokens are bearer secrets: logs carry this short hash instead.
export const tokenRef = token => createHash('sha256').update(String(token)).digest('hex').slice(0, 12)
