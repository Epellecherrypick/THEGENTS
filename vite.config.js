import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const siteUrl = env.SITE_URL || env.RENDER_EXTERNAL_URL
  return {
    plugins: [
      react(),
      {
        name: 'site-metadata',
        transformIndexHtml() {
          if (!siteUrl) return
          const site = new URL(siteUrl)
          const url = site.origin + '/'
          const image = new URL('og-preview.svg', url).href
          return [
            { tag: 'link', attrs: { rel: 'canonical', href: url }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:url', content: url }, injectTo: 'head' },
            { tag: 'meta', attrs: { property: 'og:image', content: image }, injectTo: 'head' },
            { tag: 'meta', attrs: { name: 'twitter:image', content: image }, injectTo: 'head' },
          ]
        },
      },
    ],
    server: {
      proxy: {
        '/api': `http://127.0.0.1:${env.PORT || 5000}`,
      },
    },
  }
})
