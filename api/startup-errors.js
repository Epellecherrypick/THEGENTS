const configurationMessages = new Set([
  'Invalid PORT.',
  'Invalid TRUST_PROXY_HOPS.',
  'Set SITE_URL to the public HTTPS origin.',
  'SITE_URL must be an HTTPS origin.',
  'MONGODB_URI is required in production.',
  'Set MONGODB_URI or explicitly enable DEMO_MODE=true.',
  'Set ADMIN_EMAIL and ADMIN_PASSWORD to bootstrap the admin account.',
  'Invalid admin bootstrap configuration.',
  'Admin email belongs to a customer account. Resolve this conflict before startup.',
])

export function describeStartupError(error, stage) {
  if (configurationMessages.has(error?.message)) return error.message
  const code = Number.isInteger(error?.code) ? ` (code ${error.code})` : ''
  const message = String(error?.message || '')
  if (error?.code === 11000) {
    return `${stage}: Duplicate data conflicts with a unique index${code}. Back up the database and run npm run db:check-indexes to identify duplicate groups before correcting the records.`
  }
  if (error?.code === 18 || /authentication failed|bad auth|auth failed/i.test(message)) {
    return `${stage}: MongoDB authentication failed${code}. Check the database user's username and password in MONGODB_URI. URL-encode special characters in credentials.`
  }
  if (error?.code === 13 || /not authorized|unauthorized/i.test(message)) {
    return `${stage}: MongoDB denied access${code}. Grant the database user read/write access to the configured database, including index creation.`
  }
  if (error?.name === 'MongoServerSelectionError' || /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|querySrv/i.test(message)) {
    return `${stage}: Could not reach MongoDB. Check the connection string, Atlas Network Access for Render's outbound IP ranges, and cluster availability.`
  }
  const name = typeof error?.name === 'string' && /^[A-Za-z]+$/.test(error.name) ? error.name : 'Error'
  return `${stage}: ${name}${code}. Check MongoDB connection and database permissions. No credentials were logged.`
}
