import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import type { ItemType } from '../../core/model';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { Icon } from '../../ui/icon';
import { Logo } from '../../ui/logo';

type Filter = 'all' | 'login' | 'note' | 'favorite';

@Component({
  selector: 'bn-vault-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, RouterLinkActive, Icon, Logo],
  template: `
    <div class="search">
      <div class="input-wrap">
        <bn-icon name="search" />
        <input type="search" placeholder="Search your vault" aria-label="Search" [ngModel]="query()" (ngModelChange)="query.set($event)" autocomplete="off" spellcheck="false" />
        <button class="btn btn--icon" type="button" (click)="filterOpen.set(!filterOpen())" [attr.aria-expanded]="filterOpen()" aria-label="Filter">
          <bn-icon name="filter" />
        </button>
      </div>
      @if (filterOpen()) {
        <div class="row enter-rise" role="group" aria-label="Filter">
          @for (f of filters; track f.value) {
            <button type="button" class="chip" [attr.aria-pressed]="filter() === f.value" (click)="filter.set(f.value)">{{ f.label }}</button>
          }
        </div>
      }
    </div>

    @if (session.online() === false) {
      <div class="page"><div class="banner banner--warn"><bn-icon name="cloud-off" [small]="true" /> Offline — showing your encrypted copy. Editing is paused.</div></div>
    }
    @if (vault.corrupt() > 0) {
      <div class="page"><div class="banner banner--warn">{{ vault.corrupt() }} item(s) could not be decrypted and are hidden.</div></div>
    }

    @if (visible().length) {
      <ul class="item-list stagger" data-testid="item-list">
        @for (i of visible(); track i.id; let idx = $index) {
          <li [style.--i]="idx">
            <a class="item-row" [routerLink]="['/item', i.id]" routerLinkActive="active">
              <span class="avatar" [attr.data-type]="i.item.type">{{ initial(i.item.name) }}</span>
              <span class="item-row__text">
                <strong>{{ i.item.name || 'Untitled' }}</strong>
                <span>{{ subtitle(i.item) }}</span>
              </span>
              @if (i.item.favorite) {
                <bn-icon name="star" [small]="true" />
              }
            </a>
          </li>
        }
      </ul>
    } @else if (!vault.loading()) {
      <div class="empty enter-fade">
        <bn-logo [peeled]="true" />
        @if (query() || filter() !== 'all') {
          <p>Nothing matches.</p>
        } @else {
          <h2>Your vault is empty</h2>
          <p>Add your first login with the + button.</p>
        }
      </div>
    }

    @if (vault.writable()) {
      @if (fabOpen()) {
        <div class="fab-menu">
          <button class="btn enter-rise" type="button" (click)="create('login')"><bn-icon name="key" [small]="true" /> Login</button>
          <button class="btn enter-rise" type="button" (click)="create('note')"><bn-icon name="note" [small]="true" /> Secure note</button>
        </div>
      }
      <button class="btn fab" type="button" (click)="fabOpen.set(!fabOpen())" [attr.aria-expanded]="fabOpen()" aria-label="Add item" data-testid="add">
        <bn-icon [name]="fabOpen() ? 'close' : 'plus'" />
      </button>
    }
  `,
})
export class VaultList {
  protected readonly vault = inject(VaultStore);
  protected readonly session = inject(SessionService);
  private readonly router = inject(Router);

  protected readonly query = signal('');
  protected readonly filter = signal<Filter>('all');
  protected readonly filterOpen = signal(false);
  protected readonly fabOpen = signal(false);
  protected readonly filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'login', label: 'Logins' },
    { value: 'note', label: 'Notes' },
    { value: 'favorite', label: 'Favorites' },
  ];

  protected readonly visible = computed(() => {
    const q = this.query().trim().toLowerCase();
    const f = this.filter();
    return this.vault.sorted().filter(({ item }) => {
      if (f === 'favorite' && !item.favorite) return false;
      if ((f === 'login' || f === 'note') && item.type !== f) return false;
      if (!q) return true;
      const hay = [item.name, item.type === 'login' ? item.username : '', ...(item.type === 'login' ? item.urls : [])]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  });

  protected initial(name: string): string {
    return ([...name.trim()][0] ?? '•').toUpperCase();
  }

  protected subtitle(item: import('../../core/model').Item): string {
    if (item.type === 'note') return 'Secure note';
    if (item.username) return item.username;
    const url = item.urls[0];
    if (!url) return 'Login';
    try {
      return new URL(url).hostname;
    } catch {
      return url;
    }
  }

  protected create(type: ItemType): void {
    this.fabOpen.set(false);
    void this.router.navigate(['/new', type]);
  }
}
