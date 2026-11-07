import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { parseTotp, totpCode, totpRemaining, type TotpParams } from '@banaan/crypto/totp';
import { ClipboardService } from '../../core/clipboard.service';
import { Icon } from '../../ui/icon';

const R = 10;
const CIRC = 2 * Math.PI * R;

/** Live TOTP code with a countdown ring. */
@Component({
  selector: 'bn-totp-code',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Icon],
  template: `
    @if (params(); as p) {
      <div class="totp">
        <span class="totp__code" data-testid="totp">{{ display() }}</span>
        <svg class="totp__ring" viewBox="0 0 26 26" [attr.data-low]="remaining() <= 5 ? '' : null" aria-hidden="true">
          <circle class="track" cx="13" cy="13" [attr.r]="r" />
          <circle class="bar" cx="13" cy="13" [attr.r]="r" [attr.stroke-dasharray]="circ" [attr.stroke-dashoffset]="offset()" />
        </svg>
        <span class="muted">{{ remaining() }}s</span>
        <button type="button" class="btn btn--icon" (click)="copy()" aria-label="Copy code"><bn-icon name="copy" /></button>
      </div>
    } @else {
      <span class="field__error">Invalid TOTP secret</span>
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
