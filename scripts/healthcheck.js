// Harmless probes. Run before and after each deploy: node scripts/healthcheck.js [baseUrl]
const base = process.argv[2] ?? 'http://127.0.0.1:3000'

const probes = [
  ['features', 'GET', '/features', undefined, 200],
  ['alert refuses no token', 'POST', '/alert', {}, 401],
  ['support refuses no login', 'GET', '/support/unread', undefined, 401],
  ['token refuses empty body', 'POST', '/integrations/token', {}, 400],
  ['login refuses empty body', 'POST', '/api/auth/integrity-token', {}, 400]
]

let failed = 0
for (const [name, method, path, body, expected] of probes) {
  const status = await fetch(base + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000)
  }).then(r => r.status, err => err.message)
  if (status !== expected) failed += 1
  console.log(`${status === expected ? 'ok  ' : 'FAIL'} ${name}: ${status}`)
}
process.exit(failed ? 1 : 0)
