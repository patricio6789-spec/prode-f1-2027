import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Se publica en https://patricio6789-spec.github.io/prode-f1-2027/
export default defineConfig({
  base: '/prode-f1-2027/',
  plugins: [react()],
  test: { environment: 'node' },
})
