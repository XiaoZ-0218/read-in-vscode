import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Tests import { vi, describe, it, ... } explicitly — do NOT enable
    // `globals` so a missing import is caught at type-check time.
    include: ['src/test/**/*.test.ts'],
  },
});
