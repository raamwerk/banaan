import { DOCUMENT, Injectable, effect, inject, signal } from '@angular/core';
import { SessionService } from './session.service';

/**
 * Copies secrets and clears them from the clipboard after the configured timeout (default 30 s,
 * SECURITY.md §7). Browsers only allow clipboard writes while the document is focused, so a clear
 * that fails (user switched apps) is kept pending and retried as soon as Banaan regains focus or
 * becomes visible, and on every lock. Banaan never reads the clipboard.
 */
@Injectable({ providedIn: 'root' })
export class ClipboardService {
  private readonly session = inject(SessionService);
  private readonly doc = inject(DOCUMENT);
  private generation = 0;
  private pendingClear = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Label of the last copied field, for the toast ("Password copied"). */
  readonly lastCopied = signal<{ label: string; at: number } | undefined>(undefined);

  constructor() {
    const retry = () => {
      if (this.pendingClear) void this.clear();
    };
    this.doc.defaultView?.addEventListener('focus', retry);
    this.doc.addEventListener('visibilitychange', () => {
      if (this.doc.visibilityState === 'visible') retry();
    });
    effect(() => {
      if (this.session.state() !== 'unlocked' && this.pendingSecret) void this.clear();
    });
  }

  /** True while a copied secret may still be on the clipboard. */
  private pendingSecret = false;

  async copy(text: string, label: string, secret = true): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return false;
    }
    const gen = ++this.generation;
    this.lastCopied.set({ label, at: Date.now() });
    clearTimeout(this.timer);
    this.pendingClear = false;
    this.pendingSecret = secret;
    if (secret) {
      const seconds = this.session.preferences().clipboardClearSeconds;
      this.timer = setTimeout(() => {
        if (gen === this.generation) void this.clear();
      }, seconds * 1000);
    }
    return true;
  }

  private async clear(): Promise<void> {
    try {
      await navigator.clipboard.writeText('');
      this.pendingClear = false;
      this.pendingSecret = false;
    } catch {
      // Not focused: retry on focus / visibility / lock.
      this.pendingClear = true;
    }
  }
}
