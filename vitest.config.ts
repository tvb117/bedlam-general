import { defineConfig } from 'vitest/config';

/** The normal suite. The long balance run in tools/balance has its own config and is not part of this. */
export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
  },
});
