# Deploying the relay

Server folder `~/notification-relay-server`, pm2 process `notification-relay-server`.
Every push to `main` deploys through `.github/workflows/deploy.yml`.

The workflow rewrites `.env` from GitHub secrets and copies the repo with `rsync --delete`,
so settings and files added by hand on the server are lost. It runs no tests and no health check.

## Before

1. `npm test` here.
2. A new setting needs both a GitHub secret and a line in the workflow.

## Deploy

Push to `main`, then watch the run with `gh run watch`.

## After

On the server, with the port from `.env`:

```bash
cd ~/notification-relay-server && node scripts/healthcheck.js http://127.0.0.1:<PORT>
pm2 describe notification-relay-server   # online, restart count not climbing
```

## Roll back

Revert the commit and push `main`. The workflow redeploys the earlier code.

## Once, after the first deploy

```bash
pm2 install pm2-logrotate
pm2 set pm2-logrotate:max_size 20M
pm2 set pm2-logrotate:retain 7
pm2 flush notification-relay-server   # deletes old logs, which contain full alert tokens
```

## Settings (Firestore `settings/global`, picked up within 30s)

| Key | Default | Meaning |
|---|---|---|
| `alertBurstControl` | on | `false` sends every alert at once |
| `alertBurstMinutes` | `[5, 15, 60, 360]` | waits between combined alerts |
| `alertQuietMinutes` | `15` | quiet time that restarts the schedule |
| `enforceTokenIntegrity` | off | turn on after a week without `token_integrity_failed` from real users |
| `debugWhitelistIps` | `[]` | addresses that skip the token integrity check while `skipDebugPackages` is on |
