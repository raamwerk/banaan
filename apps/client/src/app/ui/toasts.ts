import { ChangeDetectionStrategy, Component, Injectable, effect, inject, signal } from '@angular/core';
import { ClipboardService } from '../core/clipboard.service';
import { Icon } from './icon';

@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly toasts = signal<{ id: number; text: string }[]>([]);
  private next = 1;

  show(text: string, ms = 2200): void {
    const id = this.next++;
    this.toasts.update((t) => [...t.slice(-2), { id, text }]);
    setTimeout(() => this.toasts.update((t) => t.filter((x) => x.id !== id)), ms);
  }
}

@Component({
  selector: 'bn-toasts',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  host: { class: 'pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-4 md:bottom-8' },
  template: `
    <div class="contents" role="status" aria-live="polite">
      @for (t of toast.toasts(); track t.id) {
        <div
          class="flex items-center gap-2 rounded-full bg-ink-900 px-4 py-2.5 text-sm font-medium text-banana-50 shadow-lg shadow-ink-900/25"
          animate.enter="animate-pop"
          animate.leave="animate-pop-out"
        >
          <bn-icon name="check" [small]="true" class="text-banana-300" /> {{ t.text }}
        </div>
      }
    </div>
  `,
})
export class Toasts {
  protected readonly toast = inject(ToastService);
  private readonly clipboard = inject(ClipboardService);

  constructor() {
    effect(() => {
      const c = this.clipboard.lastCopied();
      if (c) this.toast.show(`${c.label} copied`);
    });
  }
}
