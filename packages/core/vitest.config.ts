import { defineConfig } from 'vitest/config';

// Own config so vitest never inherits a vite.config.ts from a parent directory (the desktop app will have one).
export default defineConfig({
  test: {
    root: '.',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // npm run coverage: lines and branches the tests run, in coverage/ (index.html, and coverage-summary.json).
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      // Data generated from the ProffieOS source, not code.
      exclude: ['src/**/*.d.ts', 'src/proffieCatalogue.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
  },
});
