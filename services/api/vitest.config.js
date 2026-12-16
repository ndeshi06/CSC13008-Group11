import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/booking-routes.test.js'],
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
