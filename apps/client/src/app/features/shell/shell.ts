import { Component, computed, inject } from '@angular/core';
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
  imports: [RouterOutlet, RouterLink, Button, IconButton, Logo, NavLink, Toasts],
  host: { class: 'block min-h-dvh animate-fade-in' },
  template: `
    @if (compact()) {
      <header
        class="sticky top-0 z-30 flex items-center gap-1 border-b border-ink-900/6 bg-banana-50/95 pt-[env(safe-area-inset-top)] pr-[max(0.75rem,env(safe-area-inset-right))] pl-[max(0.75rem,env(safe-area-inset-left))] backdrop-blur-lg"
      >
        <div class="flex h-14 flex-1 items-center gap-2.5 pl-1">
          <bn-logo class="size-8" />
          <span class="font-display text-lg font-semibold">Banaan</span>
          <span [class]="statusDot()" [attr.title]="statusText()"></span>
        </div>
        <button bnIconButton icon="refresh" type="button" (click)="vault.sync()" [disabled]="vault.syncing() || !session.online()" aria-label="Sync now"></button>
        <button bnIconButton icon="lock" type="button" (click)="session.lock()" aria-label="Lock" data-testid="lock"></button>
      </header>

      <!-- Insets on a wrapper, not on main: the screen-change slide clips to main and stays out of them. -->
      <div class="min-w-0 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]">
        <main class="min-w-0 [view-transition-name:bn-main]"><router-outlet /></main>
      </div>

      <nav
        class="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-ink-900/6 bg-white/90 pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] backdrop-blur-lg"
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
      <!-- Safe areas (a phone on its side): the side nav takes the left inset and the top/bottom ones, the
           content the top and right ones. -->
      <div class="grid min-h-dvh grid-cols-[calc(15rem+env(safe-area-inset-left))_minmax(0,1fr)]">
        <aside class="sticky top-0 flex h-dvh flex-col gap-1 border-r border-ink-900/6 bg-banana-100/60 pt-[max(1.25rem,env(safe-area-inset-top))] pr-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] pl-[calc(0.75rem+env(safe-area-inset-left))]" data-testid="side-nav">
          <div class="mb-6 flex items-center gap-2.5 px-2">
            <bn-logo class="size-9" />
            <span class="font-display text-xl font-semibold">Banaan</span>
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
        <div class="min-w-0 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)]">
          <main class="min-w-0 [view-transition-name:bn-main]"><router-outlet /></main>
        </div>
      </div>
      <!-- Behind the status bar: content scrolling up passes under this, not under the status bar text. -->
      <div aria-hidden="true" class="pointer-events-none fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-banana-50/95 backdrop-blur-lg"></div>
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
