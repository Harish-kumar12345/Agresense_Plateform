import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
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
          if (id.includes('recharts') || id.includes('d3-')) return 'vendor-recharts';
          if (id.includes('leaflet')) return 'vendor-leaflet';
          if (id.includes('framer-motion')) return 'vendor-motion';
          if (id.includes('jspdf')) return 'vendor-jspdf';
          if (id.includes('html2canvas')) return 'vendor-html2canvas';
          if (id.includes('@turf')) return 'vendor-turf';
          if (id.includes('lucide-react')) return 'vendor-icons';
          if (id.includes('@supabase')) return 'vendor-supabase';
          if (id.includes('axios') || id.includes('socket.io') || id.includes('engine.io')) return 'vendor-net';
          if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
          return 'vendor-misc';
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


