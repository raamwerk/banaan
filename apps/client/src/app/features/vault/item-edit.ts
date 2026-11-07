import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { parseTotp } from '@banaan/crypto/totp';
import { type Item, type ItemType, newItem } from '../../core/model';
import { ConflictError, VaultStore } from '../../core/vault.store';
import { Icon } from '../../ui/icon';
import { PasswordInput } from '../../ui/password-input';
import { ToastService } from '../../ui/toasts';
import { GeneratorPanel } from '../generator/generator-panel';

@Component({
  selector: 'bn-item-edit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, Icon, PasswordInput, GeneratorPanel],
  template: `
    <form class="page enter-rise" (ngSubmit)="save()" autocomplete="off" novalidate>
      <div class="page-head">
        <a class="btn btn--icon" [routerLink]="existing() ? ['/item', existing()!.id] : ['/']" aria-label="Cancel"><bn-icon name="close" /></a>
        <h2 class="grow">{{ existing() ? 'Edit' : draft().type === 'login' ? 'New login' : 'New note' }}</h2>
        <button class="btn" type="submit" [disabled]="!valid() || saving()" data-testid="save">
          @if (saving()) {
            <span class="spinner"></span>
          }
          Save
        </button>
      </div>

      <div class="card form-card">
        <div class="field">
          <label for="name">Name</label>
          <div class="input-wrap">
            <input id="name" name="name" [ngModel]="draft().name" (ngModelChange)="patch({ name: $event })" maxlength="256" placeholder="e.g. Banana Bank" />
          </div>
        </div>

        @if (draft(); as d) {
          @if (d.type === 'login') {
            <div class="field">
              <label for="username">Username or email</label>
              <div class="input-wrap">
                <input id="username" name="username" [ngModel]="d.username" (ngModelChange)="patch({ username: $event })" autocapitalize="off" spellcheck="false" />
              </div>
            </div>
            <div class="field">
              <label for="item-password">Password</label>
              <div class="row">
                <bn-password-input class="grow" inputId="item-password" [value]="d.password" (valueChange)="patch({ password: $event })" [required]="false" />
                <button class="btn btn--quiet btn--icon" type="button" (click)="showGenerator.set(!showGenerator())" aria-label="Generate password" data-testid="open-generator">
                  <bn-icon name="dice" />
                </button>
              </div>
            </div>
            @if (showGenerator()) {
              <div class="card form-card enter-rise">
                <bn-generator-panel useLabel="Use this password" (use)="usePassword($event)" />
              </div>
            }
            <div class="field">
              <span class="field__label">Websites</span>
              @for (u of d.urls; track $index; let i = $index) {
                <div class="url-row">
                  <div class="input-wrap grow">
                    <input [name]="'url' + i" [ngModel]="u" (ngModelChange)="setUrl(i, $event)" inputmode="url" autocapitalize="off" spellcheck="false" placeholder="https://" />
                  </div>
                  <button class="btn btn--icon" type="button" (click)="removeUrl(i)" aria-label="Remove website"><bn-icon name="close" /></button>
                </div>
              }
              @if (d.urls.length < 20) {
                <button class="btn btn--ghost" type="button" (click)="addUrl()"><bn-icon name="plus" [small]="true" /> Add website</button>
              }
            </div>
          }
        }

        <div class="field">
          <label for="notes">Notes</label>
          <div class="input-wrap">
            <textarea id="notes" name="notes" [ngModel]="draft().notes" (ngModelChange)="patch({ notes: $event })" maxlength="32768" rows="4"></textarea>
          </div>
        </div>

        @if (draft().type === 'login') {
          <details class="disclosure" [open]="!!loginTotp()">
            <summary><bn-icon name="chevron" [small]="true" /> Two-factor code (TOTP)</summary>
            <div class="disclosure__body field">
              <label for="totp">Setup key or otpauth:// link</label>
              <div class="input-wrap">
                <input id="totp" name="totp" class="mono" [ngModel]="loginTotp()" (ngModelChange)="patch({ totp: $event })" autocapitalize="off" spellcheck="false" />
              </div>
              @if (totpError()) {
                <span class="field__error">This doesn’t look like a valid TOTP key.</span>
              }
            </div>
          </details>
        }
      </div>
      @if (error()) {
        <p class="field__error" role="alert">{{ error() }}</p>
      }
    </form>
  `,
})
export class ItemEdit {
  /** Route param for editing (item/:id/edit). */
  readonly id = input<string>();
  /** Route param for creating (new/:type). */
  readonly type = input<ItemType>();

  private readonly vault = inject(VaultStore);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly existing = computed(() => (this.id() ? this.vault.get(this.id()!) : undefined));
  protected readonly draft = signal<Item>(newItem('login'));
  protected readonly showGenerator = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | undefined>(undefined);

  protected readonly loginTotp = computed(() => {
    const d = this.draft();
    return d.type === 'login' ? d.totp : '';
  });
  protected readonly totpError = computed(() => {
    const t = this.loginTotp().trim();
    if (!t) return false;
    try {
      parseTotp(t);
      return false;
    } catch {
      return true;
    }
  });
  protected readonly valid = computed(() => this.draft().name.trim().length > 0 && !this.totpError());

  constructor() {
    effect(() => {
      const e = this.existing();
      const t = this.type();
      untracked(() => {
        if (e) this.draft.set(structuredClone(e.item));
        else this.draft.set(newItem(t === 'note' ? 'note' : 'login'));
      });
    });
  }

  protected patch(p: Partial<Item>): void {
    this.draft.update((d) => ({ ...d, ...p }) as Item);
  }

  protected usePassword(pw: string): void {
    this.patch({ password: pw });
    this.showGenerator.set(false);
  }

  protected setUrl(i: number, value: string): void {
    this.draft.update((d) => (d.type === 'login' ? { ...d, urls: d.urls.map((u, j) => (j === i ? value : u)) } : d));
  }
  protected addUrl(): void {
    this.draft.update((d) => (d.type === 'login' ? { ...d, urls: [...d.urls, ''] } : d));
  }
  protected removeUrl(i: number): void {
    this.draft.update((d) => (d.type === 'login' ? { ...d, urls: d.urls.filter((_, j) => j !== i) } : d));
  }

  protected async save(): Promise<void> {
    if (!this.valid()) return;
    this.saving.set(true);
    this.error.set(undefined);
    const d = this.draft();
    const clean: Item = d.type === 'login' ? { ...d, name: d.name.trim(), urls: d.urls.map((u) => u.trim()).filter(Boolean), totp: d.totp.trim() } : { ...d, name: d.name.trim() };
    try {
      const saved = await this.vault.save(clean, this.existing());
      this.toast.show('Saved');
      await this.router.navigate(['/item', saved.id], { replaceUrl: true });
    } catch (e) {
      this.error.set(e instanceof ConflictError ? 'This item was changed on another device. We loaded the latest version — please re-apply your edit.' : 'Could not save. Are you online?');
    } finally {
      this.saving.set(false);
    }
  }
}
