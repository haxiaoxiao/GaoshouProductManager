import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/api/chat': {
        target: 'http://localhost:3210',
        // SSE 关键：禁用代理缓冲，确保流式事件实时透传
        configure: (proxy) => {
          proxy.on('proxyRes', (proxyRes) => {
            if (proxyRes.headers['content-type']?.includes('text/event-stream')) {
              proxyRes.headers['cache-control'] = 'no-cache';
              proxyRes.headers['x-accel-buffering'] = 'no';
              delete proxyRes.headers['content-encoding'];
            }
          });
        },
      },
      '/api': {
        target: 'http://localhost:3210',
      },
      '/ws': {
        target: 'ws://localhost:3210',
        ws: true,
      },
    },
  },
});