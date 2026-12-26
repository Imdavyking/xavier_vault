import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy: { '/api': 'http://localhost:8787' } },
  // These load their own .wasm files, which pre-bundling would break.
  optimizeDeps: { exclude: ['@noir-lang/acvm_js', '@noir-lang/noirc_abi'] },
  define: { global: 'globalThis' },
});
