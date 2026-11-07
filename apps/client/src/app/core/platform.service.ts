import { DOCUMENT, Injectable, inject, signal } from '@angular/core';

export type Platform = 'web' | 'tauri' | 'capacitor';
export type Layout = 'compact' | 'medium' | 'expanded';

interface ShellGlobals {
  __TAURI_INTERNALS__?: unknown;
  Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
}

/**
 * Detects the shell (web / Tauri desktop / Capacitor mobile) and the layout size class.
 * Look and feel are the same everywhere; only layout adapts (DESIGN.md "Platforms").
 */
@Injectable({ providedIn: 'root' })
export class PlatformService {
  private readonly doc = inject(DOCUMENT);
  readonly platform: Platform;
  readonly layout = signal<Layout>('compact');
  readonly reducedMotion = signal(false);

  constructor() {
    const w = (this.doc.defaultView ?? {}) as ShellGlobals & Window;
    this.platform = w.__TAURI_INTERNALS__ ? 'tauri' : w.Capacitor?.isNativePlatform?.() ? 'capacitor' : 'web';
    const root = this.doc.documentElement;
    root.dataset['platform'] = this.platform;

    const mm = (q: string) => this.doc.defaultView?.matchMedia?.(q);
    const medium = mm('(min-width: 720px)');
    const expanded = mm('(min-width: 1080px)');
    const motion = mm('(prefers-reduced-motion: reduce)');
    const update = () => {
      const l: Layout = expanded?.matches ? 'expanded' : medium?.matches ? 'medium' : 'compact';
      this.layout.set(l);
      root.dataset['layout'] = l;
      this.reducedMotion.set(!!motion?.matches);
    };
    update();
    medium?.addEventListener('change', update);
    expanded?.addEventListener('change', update);
    motion?.addEventListener('change', update);
  }

  /** Native shells need an explicit server URL; the web app talks to its own origin. */
  get needsServerUrl(): boolean {
    return this.platform !== 'web';
  }

  deviceName(): string {
    const ua = this.doc.defaultView?.navigator.userAgent ?? '';
    const os = /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : /iPhone|iPad/.test(ua) ? 'iOS' : 'Device';
    const app = this.platform === 'tauri' ? 'Desktop' : this.platform === 'capacitor' ? 'Mobile' : 'Web';
    return `${app} · ${os}`;
  }
}
