import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { PlatformService } from '../../core/platform.service';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { Icon } from '../../ui/icon';
import { Logo } from '../../ui/logo';
import { Toasts } from '../../ui/toasts';

/** The unlocked app: top bar, navigation (bottom on phones, side on wider screens), content. */
@Component({
  selector: 'bn-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Icon, Logo, Toasts],
  template: `
    <div class="shell enter-fade">
      <header class="topbar">
        <bn-logo [peeled]="true" />
        <span class="topbar__title grow">Banaan</span>
        <span class="status-dot" [attr.data-offline]="session.online() ? null : ''" [attr.title]="session.online() ? 'Synced' : 'Offline — read only'"></span>
        <button class="btn btn--icon" type="button" (click)="vault.sync()" [disabled]="vault.syncing() || !session.online()" aria-label="Sync now">
          <bn-icon name="refresh" />
        </button>
        <button class="btn btn--icon" type="button" (click)="session.lock()" aria-label="Lock" data-testid="lock">
          <bn-icon name="lock" />
        </button>
      </header>

      <nav class="side-nav" aria-label="Main">
        @for (l of links; track l.path) {
          <a [routerLink]="l.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: l.exact }">
            <bn-icon [name]="l.icon" /> {{ l.label }}
          </a>
        }
      </nav>

      <main class="main">
        <router-outlet />
      </main>

      @if (compact()) {
        <nav class="bottom-nav" aria-label="Main">
          @for (l of links; track l.path) {
            <a [routerLink]="l.path" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: l.exact }">
              <bn-icon [name]="l.icon" />
              <span>{{ l.label }}</span>
            </a>
          }
        </nav>
      }
      <bn-toasts />
    </div>
  `,
})
export class Shell {
  protected readonly session = inject(SessionService);
  protected readonly vault = inject(VaultStore);
  private readonly platform = inject(PlatformService);
  protected readonly compact = computed(() => this.platform.layout() === 'compact');
  protected readonly links = [
    { path: '/', label: 'Vault', icon: 'key', exact: false },
    { path: '/generator', label: 'Generator', icon: 'dice', exact: true },
    { path: '/settings', label: 'Settings', icon: 'settings', exact: true },
  ] as const;
}
