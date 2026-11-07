import { type ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withComponentInputBinding, withHashLocation, withViewTransitions } from '@angular/router';
import { provideBackend } from '../environments/backend';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // Hash routing: works identically from a web server, Tauri's asset protocol and Capacitor.
    provideRouter(routes, withComponentInputBinding(), withViewTransitions({ skipInitialTransition: true }), withHashLocation()),
    provideBackend(),
  ],
};
