// Alerts from the app's database watch scripts: their values are not percentages of one gauge.
const DATABASE_ALERTS = {
  db_down: ['Database not answering', v => `Failed ${v} checks in a row`],
  db_disk: ['Database disk nearly full', v => `Disk at ${v}%`],
  db_connections: ['Too many database connections', v => `${v}% of the limit in use`],
  db_long_query: ['Long running query', v => `Queries running over 5 minutes: ${v}`],
  db_backup: ['Database backup failed', () => 'Open the backup history for the reason'],
  db_test: ['Test alert', () => 'Database alerts reach this phone']
}

export const databaseSummary = ({ metric }) => DATABASE_ALERTS[metric]?.[0]

// Null when the worst alert is not a database one, or several alerts need the combined summary.
export function databaseNotification(icon, [worst], count) {
  const known = DATABASE_ALERTS[worst.metric]
  if (!known || count > 1) return null
  const [title, body] = known
  return { title: `${icon} ${title} - ${worst.server_name || worst.host}`, body: body(worst.value) }
}
