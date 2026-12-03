import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';

// Browser-only preview of the WealthAgent renderer (no Electron, no agent backend).
// Run with: pnpm run preview:web  → http://localhost:5173/preview.html
export default defineConfig({
  define: {
    'process.env.GOOSE_TUNNEL': JSON.stringify(false),
  },
  plugins: [tailwindcss()],
  optimizeDeps: {
    exclude: ['@aaif/goose-acp-client'],
    entries: ['preview.html'],
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    open: false,
  },
  build: {
    target: 'esnext',
    rollupOptions: { input: 'preview.html' },
  },
});
