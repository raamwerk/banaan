import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Banaan Android shell (SECURITY.md §8). The web assets are the regular client build, prepared by
 * scripts/prepare-web.mjs (adds the CSP meta tag). No server URL is baked in: users enter their
 * own Banaan server on first launch.
 */
const config: CapacitorConfig = {
  appId: 'io.github.raamwerk.banaan',
  appName: 'Banaan',
  webDir: 'www',
  loggingBehavior: 'none',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
    backgroundColor: '#e2ab12',
  },
  plugins: {},
};

export default config;
