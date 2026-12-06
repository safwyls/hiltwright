import { defineConfig } from 'vitest/config';

// Main-process services are Electron-free, so they get plain Node tests. The build test needs a real toolchain and
// is skipped unless HILTWRIGHT_TOOLCHAIN_DIR points at one (the spike cache works).
export default defineConfig({
  test: {
    root: '.',
    // .tsx for the page and hook tests, which run in a simulated browser: they start with // @vitest-environment jsdom.
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
    testTimeout: 10 * 60 * 1000,
    // npm run coverage: lines and branches the tests run, in coverage/ (index.html, and coverage-summary.json). The
    // renderer's pages count too, though only their helpers have tests: the gap is meant to show.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.d.ts'],
      reporter: ['text-summary', 'json-summary', 'html'],
      reportsDirectory: 'coverage',
    },
  },
});
