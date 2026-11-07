import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { PlatformService } from '../../core/platform.service';
import { Logo } from '../../ui/logo';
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
      <div class="panes">
        <aside class="pane-list"><bn-vault-list /></aside>
        <section class="pane-detail"><router-outlet /></section>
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
  imports: [VaultList, Logo],
  template: `
    @if (wide()) {
      <div class="empty enter-fade">
        <bn-logo [peeled]="true" />
        <p>Pick an item to see its details.</p>
      </div>
    } @else {
      <bn-vault-list />
    }
  `,
})
export class VaultIndex {
  private readonly platform = inject(PlatformService);
  protected readonly wide = computed(() => this.platform.layout() === 'expanded');
}
