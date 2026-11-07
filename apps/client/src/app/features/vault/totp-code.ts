import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { parseTotp, totpCode, totpRemaining, type TotpParams } from '@banaan/crypto/totp';
import { ClipboardService } from '../../core/clipboard.service';
import { IconButton } from '../../ui/button';

const R = 10;
const CIRC = 2 * Math.PI * R;

/** Live TOTP code with a countdown ring. */
@Component({
  selector: 'bn-totp-code',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconButton],
  host: { class: 'block' },
  template: `
    @if (params(); as p) {
      <div class="flex items-center gap-3">
        <span class="font-mono text-xl font-semibold tracking-[0.12em] text-ink-900 tabular-nums" data-testid="totp">{{ display() }}</span>
        <span class="flex items-center gap-1.5 text-xs font-medium text-ink-500 tabular-nums">
          <svg class="size-5 -rotate-90" viewBox="0 0 26 26" aria-hidden="true">
            <circle class="fill-none stroke-ink-900/10" stroke-width="3" cx="13" cy="13" [attr.r]="r" />
            <circle
              class="fill-none transition-[stroke-dashoffset] duration-1000 ease-linear"
              [class]="remaining() <= 5 ? 'stroke-red-500' : 'stroke-stem-500'"
              stroke-width="3"
              stroke-linecap="round"
              cx="13"
              cy="13"
              [attr.r]="r"
              [attr.stroke-dasharray]="circ"
              [attr.stroke-dashoffset]="offset()"
            />
          </svg>
          {{ remaining() }}s
        </span>
        <span class="flex-1"></span>
        <button bnIconButton icon="copy" type="button" class="-mr-2" (click)="copy()" aria-label="Copy code"></button>
      </div>
    } @else {
      <span class="text-sm font-medium text-red-700">Invalid TOTP secret</span>
    }
  `,
})
export class TotpCode {
  readonly secret = input.required<string>();
  private readonly clipboard = inject(ClipboardService);
  protected readonly r = R;
  protected readonly circ = CIRC;

  protected readonly params = computed<TotpParams | undefined>(() => {
    try {
      return parseTotp(this.secret());
    } catch {
      return undefined;
    }
  });
  private readonly now = signal(Date.now());
  protected readonly code = signal('');
  protected readonly remaining = computed(() => {
    const p = this.params();
    return p ? totpRemaining(p, this.now()) : 0;
  });
  protected readonly offset = computed(() => {
    const p = this.params();
    return p ? CIRC * (1 - this.remaining() / p.period) : 0;
  });
  protected readonly display = computed(() => {
    const c = this.code();
    return c.length === 6 ? `${c.slice(0, 3)} ${c.slice(3)}` : c;
  });

  constructor() {
    const timer = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => {
      const p = this.params();
      const step = p ? Math.floor(this.now() / 1000 / p.period) : 0;
      if (p) void totpCode(p, step * p.period * 1000).then((c) => this.code.set(c));
    });
  }

  protected copy(): void {
    void this.clipboard.copy(this.code(), 'Code');
  }
}
