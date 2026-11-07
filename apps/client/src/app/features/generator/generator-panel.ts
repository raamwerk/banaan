import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PasswordOptions } from '@banaan/crypto';
import { ClipboardService } from '../../core/clipboard.service';
import { CRYPTO_ENGINE } from '../../core/crypto/crypto-engine';
import { Button, IconButton } from '../../ui/button';
import { Field, Switch } from '../../ui/form';
import { Card, Disclosure, Page, PageHeader } from '../../ui/layout';
import { StrengthMeter } from '../../ui/strength-meter';

const DEFAULTS: PasswordOptions = {
  length: 20,
  lowercase: true,
  uppercase: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: false,
};

/**
 * Password generator. Generation runs in the crypto worker (libsodium, unbiased sampling).
 * The common control (length) is visible; character-set options are tucked into "Options".
 */
@Component({
  selector: 'bn-generator-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Button, Disclosure, Field, IconButton, StrengthMeter, Switch],
  host: { class: 'flex flex-col gap-5' },
  template: `
    <div class="flex items-center gap-2 rounded-2xl bg-ink-900 py-2 pr-2 pl-5 shadow-inner">
      @for (v of [value()]; track v) {
        <span class="min-w-0 flex-1 animate-fade-in py-2 font-mono text-lg leading-snug tracking-wide break-all text-banana-100" data-testid="generated">{{ v }}</span>
      }
      <button bnIconButton icon="refresh" type="button" variant="inverse" (click)="generate()" aria-label="Generate another"></button>
      @if (!useLabel()) {
        <button bnIconButton icon="copy" type="button" variant="inverse" (click)="copy()" aria-label="Copy password"></button>
      }
    </div>

    <div class="flex items-center gap-3">
      <bn-strength-meter class="flex-1" [score]="score()" />
      <span class="text-xs text-ink-500 tabular-nums">≈ {{ bits() }} bits</span>
    </div>

    <bn-field [label]="'Length: ' + options().length" for="gen-length">
      <input id="gen-length" type="range" min="8" max="64" class="w-full cursor-pointer accent-ink-900" [ngModel]="options().length" (ngModelChange)="set('length', +$event)" />
    </bn-field>

    <bn-disclosure summary="Options">
      <div class="flex flex-col divide-y divide-ink-900/[0.06]">
        @for (o of toggles; track o.key) {
          <bn-switch [checked]="options()[o.key]" (checkedChange)="set(o.key, $event)">{{ o.label }}</bn-switch>
        }
      </div>
    </bn-disclosure>

    @if (useLabel()) {
      <button bnButton block type="button" (click)="use.emit(value())" data-testid="use-password">{{ useLabel() }}</button>
    }
  `,

})
export class GeneratorPanel {
  /** When set, shows a primary button that emits the generated password. */
  readonly useLabel = input<string>('');
  readonly use = output<string>();

  private readonly engine = inject(CRYPTO_ENGINE);
  private readonly clipboard = inject(ClipboardService);
  protected readonly options = signal<PasswordOptions>(DEFAULTS);
  protected readonly value = signal('');
  protected readonly bits = signal(0);
  /** Strength bar from entropy: <40 very weak … ≥100 very strong. */
  protected readonly score = computed(() => {
    const b = this.bits();
    return b >= 100 ? 4 : b >= 75 ? 3 : b >= 55 ? 2 : b >= 40 ? 1 : 0;
  });
  protected readonly toggles: { key: 'lowercase' | 'uppercase' | 'digits' | 'symbols' | 'avoidAmbiguous'; label: string }[] = [
    { key: 'lowercase', label: 'Lower case (a–z)' },
    { key: 'uppercase', label: 'Upper case (A–Z)' },
    { key: 'digits', label: 'Digits (0–9)' },
    { key: 'symbols', label: 'Symbols (!@#…)' },
    { key: 'avoidAmbiguous', label: 'Avoid look-alikes (0/O, 1/l/I)' },
  ];

  constructor() {
    void this.generate();
  }

  protected set<K extends keyof PasswordOptions>(key: K, value: PasswordOptions[K]): void {
    const next = { ...this.options(), [key]: value };
    // Never allow all character sets off.
    if (!next.lowercase && !next.uppercase && !next.digits && !next.symbols) return;
    this.options.set(next);
    void this.generate();
  }

  protected async generate(): Promise<void> {
    const r = await this.engine.generatePassword(this.options());
    this.value.set(r.password);
    this.bits.set(r.bits);
  }

  protected copy(): void {
    void this.clipboard.copy(this.value(), 'Password');
  }
}

@Component({
  selector: 'bn-generator-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [Card, GeneratorPanel, Page, PageHeader],
  template: `
    <bn-page>
      <bn-page-header heading="Generator" />
      <bn-card><bn-generator-panel /></bn-card>
      <p class="px-1 text-sm leading-relaxed text-ink-500">Passwords are generated on this device with unbiased randomness and never leave it unless you save or copy them.</p>
    </bn-page>
  `,
})
export class GeneratorPage {}
