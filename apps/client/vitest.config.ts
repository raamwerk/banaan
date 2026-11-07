import { defineConfig } from 'vitest/config';

// Merged into the official @angular/build:unit-test builder via `runnerConfig`.
export default defineConfig({
  test: {
    environment: 'happy-dom',
    testTimeout: 30_000,
    server: {
      deps: {
        // libsodium checks `instanceof Uint8Array`; load it inside the test realm (not natively
        // by Node) so typed arrays created by test code and by jsdom are recognised.
        inline: [/libsodium/, /@serenity-kit\/opaque/],
      },
    },
  },
});
