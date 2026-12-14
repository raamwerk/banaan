import { Component, Service, computed, effect, inject, signal } from '@angular/core';
import { ClipboardService } from '../core/clipboard.service';
import { Icon } from './icon';

export type ToastTone = 'success' | 'error';

interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
}

/** How long a toast stays: errors longer, so slow readers and magnifier users can find them (WCAG 2.2.1). */
const DURATION: Record<ToastTone, number> = { success: 2200, error: 6000 };

@Service()
export class ToastService {
  readonly toasts = signal<Toast[]>([]);
  private next = 1;

  /** Short confirmation ("Saved") or, with `tone: 'error'`, a failure ("Could not save"). */
  show(text: string, opts: { tone?: ToastTone; ms?: number } = {}): void {
    const tone = opts.tone ?? 'success';
    const id = this.next++;
    this.toasts.update((t) => [...t.slice(-2), { id, text, tone }]);
    setTimeout(() => this.toasts.update((t) => t.filter((x) => x.id !== id)), opts.ms ?? DURATION[tone]);
  }
}

const TOAST = 'flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium shadow-lg';
const TONES: Record<ToastTone, string> = {
  success: `${TOAST} bg-ink-900 text-banana-50 shadow-ink-900/25`,
  error: `${TOAST} bg-red-700 text-white shadow-red-900/25`,
};

/**
 * Toast stack. Two live regions that are always in the DOM (so insertions are announced): a polite
 * status for confirmations and an alert for errors. Errors look different (alert icon, red), so
 * success and failure are never told apart by text alone.
 */
@Component({
  selector: 'bn-toasts',
  imports: [Icon],
  host: { class: 'pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] md:bottom-[calc(2rem+env(safe-area-inset-bottom))]' },
  template: `
    <div class="flex flex-col items-center gap-2" role="alert" data-testid="toast-errors">
      @for (t of errors(); track t.id) {
        <div [class]="tones.error" animate.enter="animate-pop" animate.leave="animate-pop-out">
          <bn-icon name="alert" [small]="true" class="text-white" /> {{ t.text }}
        </div>
      }
    </div>
    <div class="flex flex-col items-center gap-2" role="status" aria-live="polite">
      @for (t of successes(); track t.id) {
        <div [class]="tones.success" animate.enter="animate-pop" animate.leave="animate-pop-out">
          <bn-icon name="check" [small]="true" class="text-banana-300" /> {{ t.text }}
        </div>
      }
    </div>
  `,
})
export class Toasts {
  protected readonly toast = inject(ToastService);
  private readonly clipboard = inject(ClipboardService);
  protected readonly tones = TONES;
  protected readonly errors = computed(() => this.toast.toasts().filter((t) => t.tone === 'error'));
  protected readonly successes = computed(() => this.toast.toasts().filter((t) => t.tone === 'success'));

  constructor() {
    effect(() => {
      const c = this.clipboard.lastCopied();
      if (c) this.toast.show(`${c.label} copied`);
    });
  }
}
