import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (
            id.includes('/src/components/CropPrice/') ||
            id.includes('/src/components/Harvest/') ||
            id.includes('/src/components/Analytics/') ||
            id.includes('/src/components/OfficerDashboard')
          ) {
            return 'app-modules';
          }
          if (!id.includes('node_modules')) return;
          if (id.includes('/node_modules/jspdf')) return 'vendor-jspdf';
          if (id.includes('/node_modules/html2canvas')) return 'vendor-html2canvas';
        }
      }
    }
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      }
    }
  }
});
