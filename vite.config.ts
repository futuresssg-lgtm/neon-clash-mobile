import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  // GitHub Pages 项目站点部署在仓库子路径，本地开发和其他静态托管仍使用根路径。
  base: process.env.GITHUB_PAGES === 'true' ? '/neon-clash-mobile/' : '/',
  plugins: [react()],
})
