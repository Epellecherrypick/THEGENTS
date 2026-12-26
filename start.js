import { access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

try {
  await access(fileURLToPath(new URL('./dist/index.html', import.meta.url)))
} catch {
  console.error('Production build missing. Run npm run build first.')
  process.exit(1)
}

process.env.NODE_ENV = 'production'
await import('./server.js')
