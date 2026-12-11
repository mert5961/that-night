import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `npm run phone` serves https on the LAN so a phone can open its camera.
// `npm run dev` is plain http://localhost (camera works on localhost).
const https = process.env.HTTPS === '1';
export default defineConfig({
  base: './',
  plugins: https ? [basicSsl()] : [],
  server: { host: https, port: https ? 5443 : 5173 },
  build: { chunkSizeWarningLimit: 4000 },
});
