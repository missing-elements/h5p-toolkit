import { defineConfig } from 'vitest/config'

// Learner journeys: real content types built by h5p-author, played in the element and answered in
// a browser Node drives. The limits are the package's, for a slow runner (design/testing.md).
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // A poll's own default, 1 s, ran out on a runner while one read of the frame was still going (#333).
    expect: { poll: { timeout: 30_000 } }
  }
})
