import { defineConfig } from 'vitest/config';

// Own config so vitest never inherits a vite.config.ts from a parent directory (the desktop app will have one).
export default defineConfig({
  test: {
    root: '.',
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // A pause after each test, so a long file is not taken for a hung one.
    setupFiles: ['./test/pause.ts'],
    // The style audits run every library style through the simulator: about 2 s here, but over 5 s (vitest's default)
    // on a GitHub Windows runner with coverage on. A real hang still fails, just later.
    testTimeout: 20_000,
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
