import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    // This suite uses node:test and is run separately by `npm run test:db`.
    exclude: [...configDefaults.exclude, 'test/database.test.js'],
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
