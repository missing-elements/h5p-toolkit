import { defineConfig } from 'vitest/config'

// The app server runs as a host runs it: the command on a port, and its card and play page in
// Chromium, where a build takes seconds.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000
  }
})
