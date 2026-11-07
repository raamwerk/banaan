import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { parseTotp } from '@banaan/crypto/totp';
import { type Item, type ItemType, newItem } from '../../core/model';
import { ConflictError, VaultStore } from '../../core/vault.store';
import { Button, IconButton } from '../../ui/button';
import { Control, Field } from '../../ui/form';
import { Banner, Card, Disclosure, Page, PageHeader, Spinner } from '../../ui/layout';
import { PasswordInput } from '../../ui/password-input';
import { ToastService } from '../../ui/toasts';
import { GeneratorPanel } from '../generator/generator-panel';

@Component({
  selector: 'bn-item-edit',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, Banner, Button, Card, Control, Disclosure, Field, GeneratorPanel, IconButton, Page, PageHeader, PasswordInput, Spinner],
  template: `
    <form (ngSubmit)="save()" autocomplete="off" novalidate>
      <bn-page>
        <bn-page-header [heading]="existing() ? 'Edit' : draft().type === 'login' ? 'New login' : 'New note'">
          <a bnIconButton icon="close" leading class="-ml-2" [routerLink]="existing() ? ['/item', existing()!.id] : ['/']" aria-label="Cancel"></a>
          <button bnButton actions type="submit" [disabled]="!valid() || saving()" data-testid="save">
            @if (saving()) {
              <bn-spinner />
            }
            Save
          </button>
        </bn-page-header>

        <bn-card>
          <bn-field label="Name" for="name">
            <input bnInput id="name" name="name" [ngModel]="draft().name" (ngModelChange)="patch({ name: $event })" maxlength="256" placeholder="e.g. Banana Bank" />
          </bn-field>

          @if (draft(); as d) {
            @if (d.type === 'login') {
              <bn-field label="Username or email" for="username">
                <input bnInput id="username" name="username" [ngModel]="d.username" (ngModelChange)="patch({ username: $event })" autocapitalize="off" spellcheck="false" />
              </bn-field>
              <bn-field label="Password" for="item-password">
                <div class="flex items-center gap-2">
                  <bn-password-input class="flex-1" inputId="item-password" [value]="d.password" (valueChange)="patch({ password: $event })" [required]="false" />
                  <button
                    bnIconButton
                    icon="dice"
                    type="button"
                    variant="tinted"
                    size="lg"
                    (click)="showGenerator.set(!showGenerator())"
                    [attr.aria-expanded]="showGenerator()"
                    aria-label="Generate password"
                    data-testid="open-generator"
                  ></button>
                </div>
              </bn-field>
              @if (showGenerator()) {
                <div class="animate-rise rounded-2xl bg-banana-100/70 p-4 ring-1 ring-banana-300/60">
                  <bn-generator-panel useLabel="Use this password" (use)="usePassword($event)" />
                </div>
              }
              <bn-field label="Websites">
                <div class="flex flex-col gap-2">
                  @for (u of d.urls; track $index; let i = $index) {
                    <div class="flex animate-rise items-center gap-1">
                      <input
                        bnInput
                        [name]="'url' + i"
                        [ngModel]="u"
                        (ngModelChange)="setUrl(i, $event)"
                        inputmode="url"
                        autocapitalize="off"
                        spellcheck="false"
                        placeholder="https://"
                        [attr.aria-label]="'Website ' + (i + 1)"
                      />
                      <button bnIconButton icon="close" type="button" (click)="removeUrl(i)" aria-label="Remove website"></button>
                    </div>
                  }
                  @if (d.urls.length < 20) {
                    <button bnButton variant="ghost" size="sm" icon="plus" type="button" class="-ml-2 self-start" (click)="addUrl()">Add website</button>
                  }
                </div>
              </bn-field>
            }
          }

          <bn-field label="Notes" for="notes">
            <textarea bnInput id="notes" name="notes" [ngModel]="draft().notes" (ngModelChange)="patch({ notes: $event })" maxlength="32768" rows="4"></textarea>
          </bn-field>
        </bn-card>

        @if (draft().type === 'login') {
          <bn-disclosure summary="Two-factor code (TOTP)" [open]="!!loginTotp()">
            <bn-field label="Setup key or otpauth:// link" for="totp" [error]="totpError() ? 'This doesn’t look like a valid TOTP key.' : ''">
              <input bnInput mono id="totp" name="totp" [ngModel]="loginTotp()" (ngModelChange)="patch({ totp: $event })" autocapitalize="off" spellcheck="false" />
            </bn-field>
          </bn-disclosure>
        }

        @if (error()) {
          <bn-banner tone="danger" role="alert">{{ error() }}</bn-banner>
        }
      </bn-page>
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
