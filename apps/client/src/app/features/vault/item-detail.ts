import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { ClipboardService } from '../../core/clipboard.service';
import { ConflictError, VaultStore } from '../../core/vault.store';
import { PlatformService } from '../../core/platform.service';
import { SessionService } from '../../core/session.service';
import { Icon } from '../../ui/icon';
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
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, Icon, TotpCode],
  template: `
    @if (entry(); as e) {
      <div class="page enter-rise">
        <div class="page-head">
          <a class="btn btn--icon" routerLink="/" aria-label="Back"><bn-icon name="back" /></a>
          <span class="grow"></span>
          @if (canWrite()) {
            <button class="btn btn--icon" type="button" (click)="toggleFavorite()" [attr.aria-pressed]="e.item.favorite" aria-label="Favorite">
              <bn-icon name="star" />
            </button>
            <a class="btn btn--quiet" [routerLink]="['/item', e.id, 'edit']" data-testid="edit"><bn-icon name="edit" [small]="true" /> Edit</a>
          }
        </div>

        <div class="detail-head">
          <span class="avatar" [attr.data-type]="e.item.type">{{ initial() }}</span>
          <div class="grow">
            <h1 data-testid="item-name">{{ e.item.name || 'Untitled' }}</h1>
            <p class="muted">{{ e.item.type === 'login' ? 'Login' : 'Secure note' }}</p>
          </div>
        </div>

        <div class="card fields">
          @if (e.item.type === 'login') {
            @if (e.item.username) {
              <div class="field-row">
                <div class="field-row__body">
                  <div class="field-row__label">Username</div>
                  <div class="field-row__value">{{ e.item.username }}</div>
                </div>
                <button class="btn btn--icon" type="button" (click)="copy(e.item.username, 'Username', false)" aria-label="Copy username"><bn-icon name="copy" /></button>
              </div>
            }
            @if (e.item.password) {
              <div class="field-row">
                <div class="field-row__body">
                  <div class="field-row__label">Password</div>
                  <div class="field-row__value mono" data-testid="password">{{ revealed() ? e.item.password : '••••••••••••' }}</div>
                </div>
                <button class="btn btn--icon" type="button" (click)="revealed.set(!revealed())" [attr.aria-label]="revealed() ? 'Hide password' : 'Show password'">
                  <bn-icon [name]="revealed() ? 'eye-off' : 'eye'" />
                </button>
                <button class="btn btn--icon" type="button" (click)="copy(e.item.password, 'Password')" aria-label="Copy password"><bn-icon name="copy" /></button>
              </div>
            }
            @if (e.item.totp) {
              <div class="field-row">
                <div class="field-row__body">
                  <div class="field-row__label">One-time code</div>
                  <bn-totp-code [secret]="e.item.totp" />
                </div>
              </div>
            }
            @for (url of e.item.urls; track $index) {
              <div class="field-row">
                <div class="field-row__body">
                  <div class="field-row__label">Website</div>
                  <div class="field-row__value">{{ url }}</div>
                </div>
                @if (canOpenLinks && safe(url); as href) {
                  <a class="btn btn--icon" [href]="href" target="_blank" rel="noopener noreferrer" aria-label="Open website"><bn-icon name="external" /></a>
                }
                <button class="btn btn--icon" type="button" (click)="copy(url, 'Link', false)" aria-label="Copy link"><bn-icon name="copy" /></button>
              </div>
            }
          }
          @if (e.item.notes) {
            <div class="field-row">
              <div class="field-row__body">
                <div class="field-row__label">Notes</div>
                <div class="field-row__value field-row__value--wrap">{{ e.item.notes }}</div>
              </div>
            </div>
          }
        </div>

        <details class="disclosure">
          <summary><bn-icon name="chevron" [small]="true" /> More</summary>
          <div class="disclosure__body stack">
            <p class="muted">Created {{ e.item.createdAt | date: 'medium' }} · Updated {{ e.item.updatedAt | date: 'medium' }}</p>
            @if (canWrite()) {
              @if (confirmDelete()) {
                <div class="row">
                  <button class="btn btn--danger" type="button" (click)="remove()" data-testid="confirm-delete">Delete for good</button>
                  <button class="btn btn--ghost" type="button" (click)="confirmDelete.set(false)">Cancel</button>
                </div>
              } @else {
                <button class="btn btn--quiet" type="button" (click)="confirmDelete.set(true)" data-testid="delete"><bn-icon name="trash" [small]="true" /> Delete item</button>
              }
            }
          </div>
        </details>
      </div>
    } @else {
      <div class="empty enter-fade"><p>This item no longer exists.</p><a class="btn btn--quiet" routerLink="/">Back to vault</a></div>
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
  protected readonly revealed = signal(false);
  protected readonly confirmDelete = signal(false);
  protected readonly initial = computed(() => ([...(this.entry()?.item.name.trim() ?? '')][0] ?? '•').toUpperCase());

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
      this.toast.show(err instanceof ConflictError ? 'Changed elsewhere — reloaded' : 'Could not save');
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
      this.toast.show(err instanceof ConflictError ? 'Changed elsewhere — reloaded' : 'Could not delete');
    }
  }
}
