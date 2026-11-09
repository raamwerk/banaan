import { Component, booleanAttribute, computed, input } from '@angular/core';

/** Letter tile for an item: banana for logins, green for notes. */
@Component({
  selector: 'bn-avatar',
  host: { '[class]': 'classes()', 'aria-hidden': 'true' },
  template: `{{ letter() }}`,
})
export class Avatar {
  readonly name = input('');
  readonly kind = input<'login' | 'note'>('login');
  readonly large = input(false, { transform: booleanAttribute });
  protected readonly letter = computed(() => ([...this.name().trim()][0] ?? '•').toUpperCase());
  protected readonly classes = computed(
    () =>
      'grid shrink-0 place-items-center font-display font-semibold ' +
      (this.large() ? 'size-14 rounded-2xl text-2xl ' : 'size-10 rounded-xl text-base ') +
      (this.kind() === 'note' ? 'bg-stem-100 text-stem-600' : 'bg-banana-200 text-banana-900'),
  );
}
