import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormField, disabled, form, max, min } from '@angular/forms/signals';
import type { PasswordOptions } from '@banaan/crypto';
import { ClipboardService } from '../../core/clipboard.service';
import { CRYPTO_ENGINE } from '../../core/crypto/crypto-engine';
import { Button, IconButton } from '../../ui/button';
import { label } from '../../ui/fields/field-metadata';
import { RangeField } from '../../ui/fields/range-field';
import { SwitchField } from '../../ui/fields/switch-field';
import { Card } from '../../ui/layout/card';
import { Disclosure } from '../../ui/layout/disclosure';
import { Page } from '../../ui/layout/page';
import { PageHeader } from '../../ui/layout/page-header';
import { StrengthMeter } from '../../ui/strength-meter';

const DEFAULTS: PasswordOptions = {
  length: 20,
  lowercase: true,
  uppercase: true,
  digits: true,
  symbols: true,
  avoidAmbiguous: false,
};

const CHARACTER_SETS = ['lowercase', 'uppercase', 'digits', 'symbols'] as const;
const TOGGLES = [...CHARACTER_SETS, 'avoidAmbiguous'] as const;
const TOGGLE_LABELS: Record<(typeof TOGGLES)[number], string> = {
  lowercase: 'Lower case (a–z)',
  uppercase: 'Upper case (A–Z)',
  digits: 'Digits (0–9)',
  symbols: 'Symbols (!@#…)',
  avoidAmbiguous: 'Avoid look-alikes (0/O, 1/l/I)',
};

/**
 * Password generator. Generation runs in the crypto worker (libsodium, unbiased sampling).
 * The common control (length) is visible; character-set options are tucked into "Options".
 */
@Component({
  selector: 'bn-generator-panel',
  imports: [FormField, Button, Disclosure, IconButton, RangeField, StrengthMeter, SwitchField],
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

    <bn-range-field [formField]="optionsForm.length" />

    <bn-disclosure summary="Options">
      <div class="flex flex-col divide-y divide-ink-900/6">
        @for (key of toggles; track key) {
          <bn-switch-field [formField]="optionsForm[key]" />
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
  protected readonly options = signal<PasswordOptions>({ ...DEFAULTS });
  protected readonly optionsForm = form(this.options, (s) => {
    label(s.length, ({ value }) => `Length: ${value()}`);
    min(s.length, 8);
    max(s.length, 64);
    for (const key of TOGGLES) label(s[key], TOGGLE_LABELS[key]);
    // At least one character set stays on: the last one that is on can't be switched off.
    for (const set of CHARACTER_SETS) {
      disabled(s[set], ({ valueOf }) => valueOf(s[set]) && CHARACTER_SETS.every((other) => other === set || !valueOf(s[other])));
    }
  });
  /** Discards results of generations that were overtaken by a newer one. */
  private generation = 0;
  protected readonly value = signal('');
  protected readonly bits = signal(0);
  /** Strength bar from entropy: <40 very weak … ≥100 very strong. */
  protected readonly score = computed(() => {
    const b = this.bits();
    return b >= 100 ? 4 : b >= 75 ? 3 : b >= 55 ? 2 : b >= 40 ? 1 : 0;
  });
  protected readonly toggles = TOGGLES;

  constructor() {
    // A new password whenever the options change (and once at start).
    effect(() => {
      this.options();
      if (this.optionsForm().valid()) untracked(() => void this.generate());
    });
  }

  protected async generate(): Promise<void> {
    const ticket = ++this.generation;
    const r = await this.engine.generatePassword(this.options());
    if (ticket !== this.generation) return;
    this.value.set(r.password);
    this.bits.set(r.bits);
  }

  protected copy(): void {
    void this.clipboard.copy(this.value(), 'Password');
  }
}

@Component({
  selector: 'bn-generator-page',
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
