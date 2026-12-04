import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// The application benchmark is not part of `npm test`; it has its own include list.
export default defineConfig({
  plugins: [react()],
  test: {
    setupFiles: ['./src/testSetup.ts'],
    include: ['scripts/circular-router-rig/app-bench.tsx'],
    css: false,
    testTimeout: 3_600_000,
  },
})
