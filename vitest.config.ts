import { defineConfig } from 'vitest/config'

// Integration tests: they run against the local stack started with `npx supabase start`.
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
  },
})
