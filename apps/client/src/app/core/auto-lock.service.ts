import { DOCUMENT, Injectable, effect, inject } from '@angular/core';
import { PlatformService } from './platform.service';
import { SessionService } from './session.service';

/**
 * Auto-lock (SECURITY.md §7): after N minutes without user activity (default 5), and
 * immediately when the mobile app goes to the background. Uses wall-clock timestamps so a
 * suspended device locks as soon as it wakes.
 */
@Injectable({ providedIn: 'root' })
export class AutoLockService {
  private readonly doc = inject(DOCUMENT);
  private readonly session = inject(SessionService);
  private readonly platform = inject(PlatformService);
  private lastActivity = Date.now();
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor() {
    const win = this.doc.defaultView;
    const touch = () => (this.lastActivity = Date.now());
    for (const ev of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
      win?.addEventListener(ev, touch, { passive: true, capture: true });
    }
    this.doc.addEventListener('visibilitychange', () => {
      if (this.doc.visibilityState === 'visible') this.check();
      else if (this.platform.platform === 'capacitor') void this.session.lock();
    });
    if (this.platform.platform === 'capacitor') void this.listenNative();

    effect(() => {
      const unlocked = this.session.state() === 'unlocked';
      if (unlocked) {
        touch();
        this.timer ??= setInterval(() => this.check(), 5_000);
      } else if (this.timer) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
    });
  }

  private check(): void {
    const minutes = this.session.preferences().autoLockMinutes;
    if (this.session.state() === 'unlocked' && minutes > 0 && Date.now() - this.lastActivity > minutes * 60_000) {
      void this.session.lock();
    }
  }

  private async listenNative(): Promise<void> {
    // Lazy chunk, only loaded inside the Android shell.
    const { App } = await import('@capacitor/app');
    await App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) void this.session.lock();
    });
  }

}

