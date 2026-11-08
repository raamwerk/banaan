import { Directive, ElementRef, booleanAttribute, computed, inject, input } from '@angular/core';

const CONTROL =
  'block w-full rounded-xl bg-white px-3.5 py-2.5 text-[0.9375rem] text-ink-900 shadow-xs ring-1 ring-ink-900/12 transition duration-150 placeholder:text-ink-400 hover:ring-ink-900/20 focus:outline-none focus:ring-2 focus:ring-banana-500 disabled:opacity-60';
const FILE =
  'block w-full cursor-pointer text-sm text-ink-600 file:mr-3 file:cursor-pointer file:rounded-full file:border-0 file:bg-ink-900/6 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-ink-800 hover:file:bg-ink-900/10';

/** Styles the native element inside a field. Internal to the `*Field` controls. */
@Directive({
  selector: 'input[bnControl], textarea[bnControl], select[bnControl]',
  host: { '[class]': 'classes()' },
})
export class Control {
  readonly mono = input(false, { transform: booleanAttribute });
  private readonly isFile = (inject(ElementRef).nativeElement as HTMLElement).getAttribute('type') === 'file';
  protected readonly classes = computed(() => (this.isFile ? FILE : CONTROL + (this.mono() ? ' font-mono tracking-wide' : '')));
}
