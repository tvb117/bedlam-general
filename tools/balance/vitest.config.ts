import { defineConfig } from 'vitest/config';

/** Separate config so the long balance run is not part of the normal `npx vitest run` suite. */
export default defineConfig({
  test: {
    include: ['tools/balance/**/*.test.ts'],
    testTimeout: 3_600_000,
    hookTimeout: 3_600_000,
  },
});
