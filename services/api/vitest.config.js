
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    // These suites use node:test and run separately through the root npm scripts.
    exclude: [
      ...configDefaults.exclude,
      'test/database.test.js',
      'test/demo-dataset.test.js',
      'test/seat-rules.test.js',
    ],
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js'],
      exclude: ['src/server.js'],
      reporter: ['text', 'html', 'lcov'],
      reportsDirectory: '../../coverage/services-api',
    },
  },
});
