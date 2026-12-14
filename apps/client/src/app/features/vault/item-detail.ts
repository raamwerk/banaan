import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ClipboardService } from '../../core/clipboard.service';
import { ConflictError, VaultStore } from '../../core/vault.store';
import { PlatformService } from '../../core/platform.service';
import { SessionService } from '../../core/session.service';
import { Button, IconButton } from '../../ui/button';
import { Avatar } from '../../ui/layout/avatar';
import { Banner } from '../../ui/layout/banner';
import { Card } from '../../ui/layout/card';
import { Disclosure } from '../../ui/layout/disclosure';
import { EmptyState } from '../../ui/layout/empty-state';
import { Page } from '../../ui/layout/page';
import { PageHeader } from '../../ui/layout/page-header';
import { Row } from '../../ui/layout/row';
import { ToastService } from '../../ui/toasts';
import { TotpCode } from './totp-code';

/** Only http(s) links are ever opened (SECURITY.md §7). */
export function safeHttpUrl(raw: string): string | undefined {
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

@Component({
  selector: 'bn-item-detail',
  imports: [DatePipe, RouterLink, Avatar, Banner, Button, Card, Disclosure, EmptyState, IconButton, Page, PageHeader, Row, TotpCode],
  template: `
    @if (entry(); as e) {
      <bn-page>
        <bn-page-header>
          <a bnIconButton icon="back" leading routerLink="/" aria-label="Back" class="-ml-2 lg:hidden"></a>
          @if (canWrite()) {
            <div actions class="flex items-center gap-1">
              <button
                bnIconButton
                icon="star"
                type="button"
                [filled]="e.item.favorite"
                (click)="toggleFavorite()"
                [attr.aria-pressed]="e.item.favorite"
                aria-label="Favorite"
              ></button>
              <a bnButton variant="secondary" size="sm" icon="edit" [routerLink]="['/item', e.id, 'edit']" data-testid="edit">Edit</a>
            </div>
          }
        </bn-page-header>

        <div class="flex items-center gap-4">
          <bn-avatar large [name]="e.item.name" [kind]="e.item.type" />
          <div class="min-w-0">
            <h1 class="truncate text-2xl font-semibold" data-testid="item-name">{{ e.item.name || 'Untitled' }}</h1>
            <p class="text-sm text-ink-500">{{ e.item.type === 'login' ? 'Login' : 'Secure note' }}</p>
          </div>
        </div>

        <bn-card flush>
          @if (e.item.type === 'login') {
            @if (e.item.username) {
              <bn-row label="Username">
                {{ e.item.username }}
                <button bnIconButton icon="copy" actions type="button" (click)="copy(e.item.username, 'Username', false)" aria-label="Copy username"></button>
              </bn-row>
            }
            @if (e.item.password) {
              <bn-row label="Password">
                <span class="font-mono tracking-wide" data-testid="password">{{ revealed() ? e.item.password : '••••••••••••' }}</span>
                <button
                  bnIconButton
                  actions
                  type="button"
                  [icon]="revealed() ? 'eye-off' : 'eye'"
                  (click)="revealed.set(!revealed())"
                  [attr.aria-label]="revealed() ? 'Hide password' : 'Show password'"
                ></button>
                <button bnIconButton icon="copy" actions type="button" (click)="copy(e.item.password, 'Password')" aria-label="Copy password"></button>
              </bn-row>
            }
            @if (e.item.totp) {
              <bn-row label="One-time code"><bn-totp-code [secret]="e.item.totp" /></bn-row>
            }
            @for (url of e.item.urls; track $index) {
              <bn-row label="Website">
                {{ url }}
                @if (canOpenLinks && safe(url); as href) {
                  <a bnIconButton icon="external" actions [href]="href" target="_blank" rel="noopener noreferrer" aria-label="Open website"></a>
                }
                <button bnIconButton icon="copy" actions type="button" (click)="copy(url, 'Link', false)" aria-label="Copy link"></button>
              </bn-row>
            }
          }
          @if (e.item.notes) {
            <bn-row label="Notes"><span class="whitespace-pre-wrap">{{ e.item.notes }}</span></bn-row>
          }
          @if (empty()) {
            <bn-row><span class="text-ink-500">No details yet.</span></bn-row>
          }
        </bn-card>

        <bn-disclosure summary="More">
          <p class="text-sm text-ink-500">Created {{ e.item.createdAt | date: 'medium' }} · Updated {{ e.item.updatedAt | date: 'medium' }}</p>
          @if (canWrite()) {
            @if (confirmDelete()) {
              <bn-banner tone="danger" icon="trash">
                <p class="font-medium">Delete “{{ e.item.name || 'Untitled' }}” for good? This can’t be undone.</p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <button bnButton variant="danger" size="sm" type="button" (click)="remove()" data-testid="confirm-delete">Delete for good</button>
                  <button bnButton variant="ghost" size="sm" type="button" (click)="confirmDelete.set(false)">Cancel</button>
                </div>
              </bn-banner>
            } @else {
              <button bnButton variant="secondary" size="sm" icon="trash" type="button" class="self-start" (click)="confirmDelete.set(true)" data-testid="delete">Delete item</button>
            }
          }
        </bn-disclosure>
      </bn-page>
    } @else {
      <bn-empty-state icon="search" heading="Not found">
        This item no longer exists.
        <a bnButton variant="secondary" size="sm" actions routerLink="/" class="mt-2">Back to vault</a>
      </bn-empty-state>
    }
  `,
})
export class ItemDetail {
  readonly id = input.required<string>();
  private readonly vault = inject(VaultStore);
  private readonly session = inject(SessionService);
  private readonly clipboard = inject(ClipboardService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  /** The desktop shell grants no navigation/opener permissions (SECURITY.md §8): copy links instead. */
  protected readonly canOpenLinks = inject(PlatformService).platform !== 'tauri';

  protected readonly entry = computed(() => this.vault.items().find((i) => i.id === this.id()));
  protected readonly canWrite = computed(() => {
    const e = this.entry();
    return !!e && this.session.online() && this.vault.vaults().find((v) => v.id === e.vaultId)?.role !== 'read';
  });
  /** Nothing to show in the card (a new note, or a login with only a name). */
  protected readonly empty = computed(() => {
    const i = this.entry()?.item;
    if (!i || i.notes) return false;
    return i.type === 'note' || (!i.username && !i.password && !i.totp && !i.urls.length);
  });
  protected readonly revealed = signal(false);
  protected readonly confirmDelete = signal(false);

  constructor() {
    // The route reuses this component across items (split view): never carry a revealed password
    // or an open delete confirmation over to another item.
    effect(() => {
      this.id();
      untracked(() => {
        this.revealed.set(false);
        this.confirmDelete.set(false);
      });
    });
  }

  protected safe(url: string): string | undefined {
    return safeHttpUrl(url);
  }

  protected copy(text: string, label: string, secret = true): void {
    void this.clipboard.copy(text, label, secret);
  }

  protected async toggleFavorite(): Promise<void> {
    const e = this.entry();
    if (!e) return;
    try {
      await this.vault.save({ ...e.item, favorite: !e.item.favorite }, e);
    } catch (err) {
      this.toast.show(err instanceof ConflictError ? 'Changed elsewhere — reloaded' : 'Could not save', { tone: 'error' });
    }
  }

  protected async remove(): Promise<void> {
    const e = this.entry();
    if (!e) return;
    try {
      await this.vault.remove(e);
      this.toast.show('Item deleted');
      await this.router.navigate(['/']);
    } catch (err) {
      this.toast.show(err instanceof ConflictError ? 'Changed elsewhere — reloaded' : 'Could not delete', { tone: 'error' });
    }
  }
}
