import { defineConfig } from 'vite';

// AetherForge is a plain-Vite game. The dev server must accept the
// Arena preview host (and any LAN host) so the live preview works.
export default defineConfig({
  server: {
    host: true,
    port: 5173,
    strictPort: false,
    allowedHosts: true,
  },
  preview: {
    host: true,
    allowedHosts: true,
  },
  build: {
    target: 'es2020',
    assetsInlineLimit: 0,
  },
});
