import { Component, DOCUMENT, computed, effect, inject, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AutoLockService } from './core/auto-lock.service';
import { SessionService } from './core/session.service';
import { VaultStore } from './core/vault.store';
import { Auth } from './features/auth/auth';
import { Shell } from './features/shell/shell';
import { AnnouncerRegions } from './ui/announcer';
import { Logo } from './ui/logo';
import { Peel } from './ui/peel';

/**
 * Root: the peel covers everything until the vault is unlocked (and the recovery kit, if any,
 * was acknowledged). The app shell is only rendered once the peel is open, so no vault UI or
 * decrypted data exists in the DOM (or the tab order) while locked.
 */
@Component({
  selector: 'bn-root',
  imports: [AnnouncerRegions, Auth, Shell, Peel, Logo],
  template: `
    <bn-announcer />
    @if (peelOpen()) {
      <bn-shell />
    }
    <bn-peel [open]="peelOpen()" />
    @if (session.state() === 'booting') {
      <div class="relative z-60 grid min-h-dvh animate-fade-in place-items-center">
        <bn-logo class="size-20 animate-wobble drop-shadow-lg" />
      </div>
    } @else if (!peelOpen()) {
      <bn-auth animate.leave="animate-pop-out" />
    }
  `,
})
export class App {
  protected readonly session = inject(SessionService);
  private readonly vault = inject(VaultStore);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);

  protected readonly unlocked = computed(() => this.session.state() === 'unlocked');
  protected readonly peelOpen = computed(() => this.unlocked() && !this.session.pendingRecoveryKit());

  constructor() {
    inject(AutoLockService);
    void this.session.boot();

    effect(() => {
      const open = this.peelOpen();
      if (open) delete this.doc.documentElement.dataset['locked'];
      else this.doc.documentElement.dataset['locked'] = '';
    });

    effect(() => {
      const unlocked = this.unlocked();
      untracked(() => {
        if (unlocked) {
          void this.vault.load();
        } else {
          // Drop every decrypted value and leave detail routes.
          this.vault.clear();
          void this.router.navigateByUrl('/');
        }
      });
    });
  }
}
