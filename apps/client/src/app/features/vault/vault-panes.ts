import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PlatformService } from '../../core/platform.service';
import { EmptyState } from '../../ui/layout';
import { VaultList } from './vault-list';

/**
 * Vault layout. Phones: one screen at a time (list → detail). Wide screens: list and detail
 * side by side (DESIGN.md "Platforms & layout").
 */
@Component({
  selector: 'bn-vault-panes',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, VaultList],
  template: `
    @if (wide()) {
      <div class="grid min-h-dvh grid-cols-[22rem_minmax(0,1fr)]">
        <aside class="sticky top-0 h-dvh overflow-y-auto border-r border-ink-900/[0.06]"><bn-vault-list [pane]="true" /></aside>
        <section class="min-w-0"><router-outlet /></section>
      </div>
    } @else {
      <router-outlet />
    }
  `,
})
export class VaultPanes {
  private readonly platform = inject(PlatformService);
  protected readonly wide = computed(() => this.platform.layout() === 'expanded');
}

/** Index route: the list on phones, a friendly placeholder next to the list on wide screens. */
@Component({
  selector: 'bn-vault-index',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VaultList, EmptyState],
  template: `
    @if (wide()) {
      <bn-empty-state class="min-h-dvh justify-center" heading="Nothing selected">Pick an item on the left to see its details.</bn-empty-state>
    } @else {
      <bn-vault-list />
    }
  `,
})
export class VaultIndex {
  private readonly platform = inject(PlatformService);
  protected readonly wide = computed(() => this.platform.layout() === 'expanded');
}
