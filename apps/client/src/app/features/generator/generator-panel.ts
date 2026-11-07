import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { PasswordOptions } from '@banaan/crypto';
import { ClipboardService } from '../../core/clipboard.service';
import { CRYPTO_ENGINE } from '../../core/crypto/crypto-engine';
import { Icon } from '../../ui/icon';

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
  imports: [FormsModule, Icon],
  template: `
    <div class="stack">
      <div class="gen-output">
        @for (v of [value()]; track v) {
          <span class="gen-output__value enter-fade" data-testid="generated">{{ v }}</span>
        }
        <button class="btn btn--icon" type="button" (click)="generate()" aria-label="Generate another"><bn-icon name="refresh" /></button>
        @if (!useLabel()) {
          <button class="btn btn--icon" type="button" (click)="copy()" aria-label="Copy password"><bn-icon name="copy" /></button>
        }
      </div>
      <p class="field__hint">≈ {{ bits() }} bits of entropy</p>

      <div class="field">
        <label for="gen-length">Length: {{ options().length }}</label>
        <input id="gen-length" type="range" min="8" max="64" [ngModel]="options().length" (ngModelChange)="set('length', +$event)" />
      </div>

      <details class="disclosure">
        <summary><bn-icon name="chevron" [small]="true" /> Options</summary>
        <div class="disclosure__body stack">
          @for (o of toggles; track o.key) {
            <label class="switch">
              <input type="checkbox" [ngModel]="options()[o.key]" (ngModelChange)="set(o.key, $event)" />
              <span>{{ o.label }}</span>
            </label>
          }
        </div>
      </details>

      @if (useLabel()) {
        <button class="btn btn--block" type="button" (click)="use.emit(value())" data-testid="use-password">{{ useLabel() }}</button>
      }
    </div>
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
  imports: [GeneratorPanel],
  template: `
    <div class="page enter-rise">
      <div class="page-head"><h1>Generator</h1></div>
      <div class="card form-card"><bn-generator-panel /></div>
    </div>
  `,
})
export class GeneratorPage {}
