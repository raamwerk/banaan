import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { FormField, FormRoot, form, maxLength, validate } from '@angular/forms/signals';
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
  imports: [FormField, FormRoot, RouterLink, Banner, Button, Card, Control, Disclosure, Field, GeneratorPanel, IconButton, Page, PageHeader, PasswordInput, Spinner],
  template: `
    <form [formRoot]="editForm" autocomplete="off">
      <bn-page>
        <bn-page-header [heading]="existing() ? 'Edit' : base().type === 'login' ? 'New login' : 'New note'">
          <a bnIconButton icon="close" leading class="-ml-2" [routerLink]="existing() ? ['/item', existing()!.id] : ['/']" aria-label="Cancel"></a>
          <button bnButton actions type="submit" [disabled]="editForm().invalid() || saving()" data-testid="save">
            @if (saving()) {
              <bn-spinner />
            }
            Save
          </button>
        </bn-page-header>

        <bn-card>
          <bn-field label="Name" for="name" [control]="editForm.name">
            <input bnInput id="name" [formField]="editForm.name" placeholder="e.g. Banana Bank" />
          </bn-field>

          @if (base().type === 'login') {
              <bn-field label="Username or email" for="username">
                <input bnInput id="username" [formField]="editForm.username" autocapitalize="off" spellcheck="false" />
              </bn-field>
              <bn-field label="Password" for="item-password">
                <div class="flex items-center gap-2">
                  <bn-password-input class="flex-1" inputId="item-password" [formField]="editForm.password" />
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
                  @for (url of editForm.urls; track $index; let i = $index) {
                    <div class="flex animate-rise items-center gap-1">
                      <input
                        bnInput
                        [formField]="url"
                        inputmode="url"
                        autocapitalize="off"
                        spellcheck="false"
                        placeholder="https://"
                        [attr.aria-label]="'Website ' + (i + 1)"
                      />
                      <button bnIconButton icon="close" type="button" (click)="removeUrl(i)" aria-label="Remove website"></button>
                    </div>
                  }
                  @if (editForm.urls.length < 20) {
                    <button bnButton variant="ghost" size="sm" icon="plus" type="button" class="-ml-2 self-start" (click)="addUrl()">Add website</button>
                  }
                </div>
              </bn-field>
          }

          <bn-field label="Notes" for="notes" [control]="editForm.notes">
            <textarea bnInput id="notes" [formField]="editForm.notes" rows="4"></textarea>
          </bn-field>
        </bn-card>

        @if (base().type === 'login') {
          <bn-disclosure summary="Two-factor code (TOTP)" [open]="!!draft().totp">
            <bn-field label="Setup key or otpauth:// link" for="totp" [control]="editForm.totp">
              <input bnInput mono id="totp" [formField]="editForm.totp" autocapitalize="off" spellcheck="false" />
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
  /** The item being edited: type, favourite and timestamps come from here, the rest from the draft. */
  protected readonly base = signal<Item>(newItem('login'));
  protected readonly draft = signal<Draft>(toDraft(newItem('login')));
  protected readonly editForm = form(
    this.draft,
    (s) => {
      validate(s.name, ({ value }) => (value().trim() ? undefined : { kind: 'required', message: 'Give it a name.' }));
      maxLength(s.name, 256, { message: 'Keep the name under 256 characters.' });
      maxLength(s.notes, 32768, { message: 'Notes are limited to 32,768 characters.' });
      validate(s.totp, ({ value }) =>
        this.base().type === 'login' && !isValidTotp(value()) ? { kind: 'totp', message: 'This doesn’t look like a valid TOTP key.' } : undefined,
      );
    },
    { submission: { action: () => this.save() } },
  );
  protected readonly showGenerator = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | undefined>(undefined);

  constructor() {
    effect(() => {
      const e = this.existing();
      const t = this.type();
      untracked(() => {
        const item = e ? structuredClone(e.item) : newItem(t === 'note' ? 'note' : 'login');
        this.base.set(item);
        this.draft.set(toDraft(item));
      });
    });
  }

  protected usePassword(pw: string): void {
    this.draft.update((d) => ({ ...d, password: pw }));
    this.showGenerator.set(false);
  }

  protected addUrl(): void {
    this.draft.update((d) => ({ ...d, urls: [...d.urls, ''] }));
  }
  protected removeUrl(i: number): void {
    this.draft.update((d) => ({ ...d, urls: d.urls.filter((_, j) => j !== i) }));
  }

  /** Form submission action; runs only when the form is valid. */
  private async save(): Promise<undefined> {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set(undefined);
    const clean = fromDraft(this.base(), this.draft());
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

/** The editable fields of an item, flat, so each is a form field (a note ignores the login fields). */
interface Draft {
  name: string;
  username: string;
  password: string;
  urls: string[];
  notes: string;
  totp: string;
}

function toDraft(item: Item): Draft {
  return item.type === 'login'
    ? { name: item.name, username: item.username, password: item.password, urls: [...item.urls], notes: item.notes, totp: item.totp }
    : { name: item.name, username: '', password: '', urls: [], notes: item.notes, totp: '' };
}

function fromDraft(base: Item, d: Draft): Item {
  const name = d.name.trim();
  return base.type === 'login'
    ? { ...base, name, username: d.username, password: d.password, urls: d.urls.map((u) => u.trim()).filter(Boolean), notes: d.notes, totp: d.totp.trim() }
    : { ...base, name, notes: d.notes };
}

function isValidTotp(value: string): boolean {
  const t = value.trim();
  if (!t) return true;
  try {
    parseTotp(t);
    return true;
  } catch {
    return false;
  }
}
