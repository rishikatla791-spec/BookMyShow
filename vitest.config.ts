import { defineConfig } from 'vitest/config'

// Integration tests: they run against the local stack started with `npx supabase start`.
// Files run one after another: they share one database, and timing checks (realtime latency)
// are only meaningful when a 50-user stampede is not running next to them.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    fileParallelism: false,
  },
})
