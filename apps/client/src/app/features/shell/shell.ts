import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterOutlet } from '@angular/router';
import { filter, map } from 'rxjs';
import { PlatformService } from '../../core/platform.service';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { Button, IconButton } from '../../ui/button';
import { Logo } from '../../ui/logo';
import { NavLink } from '../../ui/nav-link';
import { Toasts } from '../../ui/toasts';

/**
 * The unlocked app. Phones: top bar + bottom navigation. Wider screens: a sidebar with the
 * navigation, sync status and lock button (DESIGN.md "Platforms & layout").
 */
@Component({
  selector: 'bn-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterOutlet, RouterLink, Button, IconButton, Logo, NavLink, Toasts],
  host: { class: 'block min-h-dvh animate-fade-in' },
  template: `
    @if (compact()) {
      <header
        class="sticky top-0 z-30 flex items-center gap-1 border-b border-ink-900/[0.06] bg-banana-50/85 px-3 pt-[env(safe-area-inset-top)] backdrop-blur-lg"
      >
        <div class="flex h-14 flex-1 items-center gap-2.5 pl-1">
          <bn-logo [peeled]="true" class="size-8" />
          <span class="text-lg font-bold tracking-tight">Banaan</span>
          <span [class]="statusDot()" [attr.title]="statusText()"></span>
        </div>
        <button bnIconButton icon="refresh" type="button" (click)="vault.sync()" [disabled]="vault.syncing() || !session.online()" aria-label="Sync now"></button>
        <button bnIconButton icon="lock" type="button" (click)="session.lock()" aria-label="Lock" data-testid="lock"></button>
      </header>

      <main class="min-w-0"><router-outlet /></main>

      <nav
        class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-ink-900/[0.06] bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg"
        aria-label="Main"
        data-testid="bottom-nav"
      >
        @for (l of links; track l.path) {
          <a bnNavLink variant="bottom" [icon]="l.icon" [routerLink]="l.path" [attr.aria-current]="active() === l.path ? 'page' : null">
            {{ l.label }}
          </a>
        }
      </nav>
    } @else {
      <div class="grid min-h-dvh grid-cols-[15rem_minmax(0,1fr)]">
        <aside class="sticky top-0 flex h-dvh flex-col gap-1 border-r border-ink-900/[0.06] bg-banana-100/60 px-3 py-5" data-testid="side-nav">
          <div class="mb-6 flex items-center gap-2.5 px-2">
            <bn-logo [peeled]="true" class="size-9" />
            <span class="text-xl font-bold tracking-tight">Banaan</span>
          </div>
          <nav class="flex flex-col gap-1" aria-label="Main">
            @for (l of links; track l.path) {
              <a bnNavLink [icon]="l.icon" [routerLink]="l.path" [attr.aria-current]="active() === l.path ? 'page' : null">
                {{ l.label }}
              </a>
            }
          </nav>
          <div class="mt-auto flex flex-col gap-3">
            <div class="flex items-center gap-2 px-3 text-sm text-ink-500">
              <span [class]="statusDot()"></span>
              <span class="flex-1">{{ statusText() }}</span>
              <button bnIconButton icon="refresh" type="button" size="sm" class="-mr-1.5" (click)="vault.sync()" [disabled]="vault.syncing() || !session.online()" aria-label="Sync now"></button>
            </div>
            <button bnButton variant="secondary" icon="lock" block type="button" (click)="session.lock()" data-testid="lock">Lock</button>
          </div>
        </aside>
        <main class="min-w-0"><router-outlet /></main>
      </div>
    }
    <bn-toasts />
  `,
})
export class Shell {
  protected readonly session = inject(SessionService);
  protected readonly vault = inject(VaultStore);
  private readonly platform = inject(PlatformService);
  protected readonly compact = computed(() => this.platform.layout() === 'compact');
  protected readonly statusText = computed(() => (this.vault.syncing() ? 'Syncing…' : this.session.online() ? 'Synced' : 'Offline · read only'));
  protected readonly statusDot = computed(
    () => 'size-2 shrink-0 rounded-full transition-colors ' + (this.session.online() ? 'bg-stem-500' : 'bg-ink-400') + (this.vault.syncing() ? ' animate-pulse' : ''),
  );
  private readonly router = inject(Router);
  private readonly url = toSignal(
    this.router.events.pipe(
      filter((e) => e instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );
  /** The nav entry for the current URL; every route that is not generator/settings belongs to the vault. */
  protected readonly active = computed(() => {
    const u = this.url();
    return u.startsWith('/generator') ? '/generator' : u.startsWith('/settings') ? '/settings' : '/';
  });
  protected readonly links = [
    { path: '/', label: 'Vault', icon: 'key' },
    { path: '/generator', label: 'Generator', icon: 'dice' },
    { path: '/settings', label: 'Settings', icon: 'settings' },
  ] as const;
}
