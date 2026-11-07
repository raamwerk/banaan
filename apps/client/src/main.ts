import { bootstrapApplication } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfig } from './app/app.config';
import { installTrustedTypesPolicy } from './trusted-types';

installTrustedTypesPolicy();
bootstrapApplication(App, appConfig).catch(() => {
  // Never log details: errors could contain data (SECURITY.md §7).
  console.error('Banaan failed to start');
});
