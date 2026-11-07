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
  template: `
    <div class="toast-host" role="status" aria-live="polite">
      @for (t of toast.toasts(); track t.id) {
        <div class="toast" animate.enter="enter-pop" animate.leave="leave-pop"><bn-icon name="check" [small]="true" /> {{ t.text }}</div>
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
