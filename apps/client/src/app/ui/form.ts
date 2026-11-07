import { ChangeDetectionStrategy, Component, Directive, ElementRef, booleanAttribute, computed, inject, input, model } from '@angular/core';

/**
 * Label + control + hint/error. Project the control (an `input[bnInput]`, `bn-password-input`, …):
 * `<bn-field label="Name" for="name" hint="…"><input bnInput id="name" /></bn-field>`.
 * Without `for`, the label is rendered as a plain caption (for groups of controls).
 */
@Component({
  selector: 'bn-field',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex flex-col gap-1.5' },
  template: `
    @if (label()) {
      @if (for()) {
        <label [for]="for()" class="text-sm font-medium text-ink-700">{{ label() }}</label>
      } @else {
        <span class="text-sm font-medium text-ink-700">{{ label() }}</span>
      }
    }
    <ng-content />
    @if (error()) {
      <p class="animate-fade-in text-sm font-medium text-red-700" role="alert">{{ error() }}</p>
    } @else if (hint()) {
      <p [id]="hintId() || null" class="text-[0.8125rem] leading-snug text-ink-500">{{ hint() }}</p>
    }
  `,
})
export class Field {
  readonly label = input('');
  readonly for = input('');
  readonly hint = input('');
  /** Id of the hint, for the control's aria-describedby. */
  readonly hintId = input('');
  readonly error = input('');
}

const CONTROL =
  'block w-full rounded-xl bg-white px-3.5 py-2.5 text-[0.9375rem] text-ink-900 shadow-xs ring-1 ring-ink-900/12 transition duration-150 placeholder:text-ink-400 hover:ring-ink-900/20 focus:outline-none focus:ring-2 focus:ring-banana-500 disabled:opacity-60';
const FILE =
  'block w-full cursor-pointer text-sm text-ink-600 file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-ink-900/[0.06] file:px-4 file:py-2 file:text-sm file:font-semibold file:text-ink-800 hover:file:bg-ink-900/10';

/** Styles a native text input, textarea, select or file input. `mono` for keys and codes. */
@Directive({
  selector: 'input[bnInput], textarea[bnInput], select[bnInput]',
  host: { '[class]': 'classes()' },
})
export class Control {
  readonly mono = input(false, { transform: booleanAttribute });
  private readonly isFile = (inject(ElementRef).nativeElement as HTMLElement).getAttribute('type') === 'file';
  protected readonly classes = computed(() => (this.isFile ? FILE : CONTROL + (this.mono() ? ' font-mono tracking-wide' : '')));
}

/** A labelled on/off switch backed by a real checkbox. */
@Component({
  selector: 'bn-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <label class="flex cursor-pointer items-center justify-between gap-4 py-1.5">
      <span class="text-[0.9375rem] text-ink-800"><ng-content /></span>
      <input
        type="checkbox"
        role="switch"
        [name]="name()"
        [checked]="checked()"
        (change)="toggle($event)"
        class="relative h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-ink-900/15 transition-colors duration-200 before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-white before:shadow-sm before:transition-transform before:duration-200 before:ease-spring checked:bg-stem-500 checked:before:translate-x-4"
      />
    </label>
  `,
})
export class Switch {
  readonly checked = model(false);
  readonly name = input('');

  protected toggle(e: Event): void {
    this.checked.set((e.target as HTMLInputElement).checked);
  }
}
