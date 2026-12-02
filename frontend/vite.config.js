import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import { fileURLToPath, URL } from 'node:url'
import fs from 'node:fs'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const adminPublic = path.resolve(__dirname, '../admin/public')
const frontendPublic = path.resolve(__dirname, 'public')
const frontendAssets = path.resolve(__dirname, 'src/assets')

const syncAdminAssets = () => {
  const assetsToSync = [
    'varnika-logo-transparent.png',
    'varnika-logo.png',
    'varnika-flower.png',
    'varnika-flower-emerald.png',
  ]
  for (const file of assetsToSync) {
    const src = path.join(adminPublic, file)
    const destPublic = path.join(frontendPublic, file)
    const destAssets = path.join(frontendAssets, file)
    try {
      if (fs.existsSync(src)) {
        fs.copyFileSync(src, destPublic)
        if (fs.existsSync(frontendAssets)) {
          fs.copyFileSync(src, destAssets)
        }
      }
    } catch {
      // ignore copy errors
    }
  }
}

syncAdminAssets()

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'sync-admin-assets',
      buildStart() {
        syncAdminAssets()
      },
    },
  ],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
})
