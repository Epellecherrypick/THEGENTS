import 'dotenv/config'
import { access, readFile } from 'node:fs/promises'
import { validEmail, validPassword, normalizeEmail } from '../api/auth.js'

const checks = []
const check = (label, pass) => checks.push({ label, pass: Boolean(pass) })
const [major, minor] = process.versions.node.split('.').map(Number)
check('Node.js 22.12 or newer', major > 22 || (major === 22 && minor >= 12))
check('MongoDB URI configured', /^mongodb(\+srv)?:\/\//.test(process.env.MONGODB_URI || ''))
check('Admin email configured', validEmail(normalizeEmail(process.env.ADMIN_EMAIL)))
check('Admin password has 12–128 characters', validPassword(process.env.ADMIN_PASSWORD))
check('Demo-only server mode disabled', process.env.DEMO_MODE !== 'true')
let site
try { site = new URL(process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL) } catch { /* Report the missing configuration below. */ }
check('Public HTTPS site origin configured', site?.protocol === 'https:' && site.pathname === '/' && !site.search && !site.hash)
for (const key of ['ZOHO_SMTP_HOST', 'ZOHO_SMTP_USER', 'ZOHO_SMTP_PASSWORD', 'RECAPTCHA_SITE_KEY', 'RECAPTCHA_SECRET_KEY', 'PAYSTACK_SECRET_KEY']) {
  check(`${key} configured`, Boolean(process.env[key]?.trim()))
}
check('AUTH_CODE_SECRET has at least 32 characters', (process.env.AUTH_CODE_SECRET || '').length >= 32)
check('Zoho SMTP port is 465 or 587', ['465', '587'].includes(process.env.ZOHO_SMTP_PORT || '465'))
for (const key of ['VITE_SUPPORT_EMAIL', 'VITE_DELIVERY_INFO', 'VITE_RETURNS_INFO']) {
  check(`${key} configured`, Boolean(process.env[key]?.trim()))
}
try {
  await access('dist/index.html')
  const html = await readFile('dist/index.html', 'utf8')
  check('Production build includes site metadata', Boolean(site && html.includes(site.origin)))
} catch {
  check('Production build exists', false)
}
for (const { label, pass } of checks) console.log(`${pass ? 'PASS' : 'FAIL'}  ${label}`)
if (checks.some(({ pass }) => !pass)) process.exitCode = 1
console.log('This check does not verify database connectivity, email delivery, CAPTCHA or payments.')
