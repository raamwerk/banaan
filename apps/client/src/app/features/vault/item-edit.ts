import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { FormField, FormRoot, applyEach, form, maxLength, required, validate } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { parseTotp } from '@banaan/crypto/totp';
import { type DecryptedItem, type Item, type ItemType, newItem } from '../../core/model';
import { ConflictError, VaultStore } from '../../core/vault.store';
import { Announcer } from '../../ui/announcer';
import { Button, IconButton } from '../../ui/button';
import { hideLabel, inputMode, label, mono, optional, placeholder } from '../../ui/fields/field-metadata';
import { FieldAction } from '../../ui/fields/field-slots';
import { focusFirstInvalid } from '../../ui/fields/focus-first-invalid';
import { Fieldset } from '../../ui/fields/fieldset';
import { TextField } from '../../ui/fields/text-field';
import { TextareaField } from '../../ui/fields/textarea-field';
import { Banner } from '../../ui/layout/banner';
import { Card } from '../../ui/layout/card';
import { Disclosure } from '../../ui/layout/disclosure';
import { Page } from '../../ui/layout/page';
import { PageHeader } from '../../ui/layout/page-header';
import { Spinner } from '../../ui/layout/spinner';
import { PasswordField } from '../../ui/fields/password-field';
import { ToastService } from '../../ui/toasts';
import { GeneratorPanel } from '../generator/generator-panel';

@Component({
  selector: 'bn-item-edit',
  imports: [
    FormField,
    FormRoot,
    RouterLink,
    Banner,
    Button,
    Card,
    Disclosure,
    FieldAction,
    Fieldset,
    GeneratorPanel,
    IconButton,
    Page,
    PageHeader,
    PasswordField,
    Spinner,
    TextField,
    TextareaField,
  ],
  template: `
    <form [formRoot]="editForm" autocomplete="off">
      <bn-page>
        <bn-page-header [heading]="loaded() ? 'Edit' : base().type === 'login' ? 'New login' : 'New note'">
          <a bnIconButton icon="close" leading class="-ml-2" [routerLink]="loaded() && !deleted() ? ['/item', loaded()!.id] : ['/']" aria-label="Cancel"></a>
          <button bnButton actions type="submit" [disabled]="saving() || deleted()" data-testid="save">
            @if (saving()) {
              <bn-spinner />
            }
            Save
          </button>
        </bn-page-header>

        @if (error()) {
          <!-- Next to Save and the other notices. Like the sign-in error (DESIGN.md): stays up, faded, while
               saving again; announced on every failure; scrolled into view if Enter in a field far below sent it. -->
          <bn-banner #saveError tone="danger" data-testid="save-error" class="transition-opacity duration-200" [class.opacity-75]="saving()">{{ error() }}</bn-banner>
        }
        @if (deleted()) {
          <bn-banner tone="danger" icon="trash" role="alert" data-testid="deleted-elsewhere">This item was deleted on another device, so it can’t be saved.</bn-banner>
        } @else if (conflict()) {
          <bn-banner tone="warn" role="alert" data-testid="conflict">
            This item was changed on another device while you edited it. Your edits are still here: save again to replace that version with yours, or load the latest
            version (your edits are then discarded).
            <button bnButton variant="secondary" size="sm" type="button" class="mt-2" (click)="loadLatest()">Load the latest version</button>
          </bn-banner>
        } @else if (changedElsewhere()) {
          <bn-banner tone="warn" role="alert" data-testid="changed-elsewhere">
            This item was changed on another device. Your edits are kept here; saving asks before it replaces that version.
            <button bnButton variant="secondary" size="sm" type="button" class="mt-2" (click)="loadLatest()">Load the latest version</button>
          </bn-banner>
        }

        <bn-card>
          <bn-text-field [formField]="editForm.name" />

          @if (base().type === 'login') {
            <bn-text-field [formField]="editForm.username" />
            <bn-password-field [formField]="editForm.password">
              <button
                bnIconButton
                bnFieldAction
                icon="dice"
                type="button"
                variant="tinted"
                size="lg"
                (click)="showGenerator.set(!showGenerator())"
                [attr.aria-expanded]="showGenerator()"
                aria-label="Generate password"
                data-testid="open-generator"
              ></button>
            </bn-password-field>
            @if (showGenerator()) {
              <div class="animate-rise rounded-2xl bg-banana-100/70 p-4 ring-1 ring-banana-300/60">
                <bn-generator-panel useLabel="Use this password" (use)="usePassword($event)" />
              </div>
            }
            <bn-fieldset legend="Websites" [optional]="true">
              @for (url of editForm.urls; track $index; let i = $index) {
                <bn-text-field class="animate-rise" [formField]="url">
                  <button bnIconButton bnFieldAction icon="close" type="button" (click)="removeUrl(i)" aria-label="Remove website"></button>
                </bn-text-field>
              }
              @if (editForm.urls.length < 20) {
                <button bnButton variant="ghost" size="sm" icon="plus" type="button" class="-ml-2 self-start" (click)="addUrl()">Add website</button>
              }
            </bn-fieldset>
          }

          <bn-textarea-field [formField]="editForm.notes" [rows]="4" />
        </bn-card>

        @if (base().type === 'login') {
          <bn-disclosure summary="Two-factor code (TOTP)" [open]="totpOpen()" (toggled)="totpOpen.set($event)">
            <bn-text-field [formField]="editForm.totp" />
          </bn-disclosure>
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
  private readonly announcer = inject(Announcer);
  private readonly injector = inject(Injector);
  private readonly saveError = viewChild('saveError', { read: ElementRef<HTMLElement> });

  protected readonly existing = computed(() => (this.id() ? this.vault.get(this.id()!) : undefined));
  /** The item being edited: type, favourite and timestamps come from here, the rest from the draft. */
  protected readonly base = signal<Item>(newItem('login'));
  protected readonly draft = signal<Draft>(toDraft(newItem('login')));
  protected readonly editForm = form(
    this.draft,
    (s) => {
      label(s.name, 'Name');
      placeholder(s.name, 'e.g. Banana Bank');
      label(s.username, 'Username or email');
      optional(s.username);
      label(s.password, 'Password');
      optional(s.password);
      applyEach(s.urls, (url) => {
        label(url, ({ index }) => `Website ${index() + 1}`);
        hideLabel(url);
        placeholder(url, 'https://');
        inputMode(url, 'url');
      });
      label(s.notes, 'Notes');
      optional(s.notes);
      label(s.totp, 'Setup key or otpauth:// link');
      optional(s.totp);
      mono(s.totp);

      required(s.name, { message: 'Give it a name.' });
      validate(s.name, ({ value }) => (value() && !value().trim() ? { kind: 'blank', message: 'Give it a name.' } : undefined));
      maxLength(s.name, 256, { message: 'Keep the name under 256 characters.' });
      maxLength(s.notes, 32768, { message: 'Notes are limited to 32,768 characters.' });
      validate(s.totp, ({ value }) =>
        this.base().type === 'login' && !isValidTotp(value()) ? { kind: 'totp', message: 'This doesn’t look like a valid TOTP key.' } : undefined,
      );
    },
    { submission: { action: () => this.save(), onInvalid: () => this.showFirstError() } },
  );
  protected readonly showGenerator = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | undefined>(undefined);
  /** A save hit a newer version: the draft is kept on top of it, saving again replaces it. */
  protected readonly conflict = signal(false);

  /** The stored version the draft was loaded from; a save is checked against its revision. */
  protected readonly loaded = signal<DecryptedItem | undefined>(undefined);
  /** The item was deleted elsewhere while it was open here. */
  protected readonly deleted = computed(() => !!this.loaded() && !!this.id() && !this.existing() && !this.vault.loading());
  /** A newer version arrived (sync) after the user started editing. */
  protected readonly changedElsewhere = computed(() => {
    const e = this.existing();
    const l = this.loaded();
    return !!e && !!l && e.revision !== l.revision && this.editForm().dirty() && !this.saving();
  });
  /** The TOTP section starts open when the item has a key; typing never closes it under the user. */
  protected readonly totpOpen = signal(false);
  private routeKey?: string;

  constructor() {
    // Load the draft once per route (item id, or new type). Every sync rebuilds the item objects,
    // so reacting to each new object would throw away what the user typed: only a newer revision
    // counts, and it replaces the draft only while the user hasn't edited anything (the form is
    // not dirty). Once they have, a banner offers the newer version instead: the field under the
    // cursor never changes by itself.
    effect(() => {
      const e = this.existing();
      const key = this.id() ? `item:${this.id()}` : `new:${this.type()}`;
      const edited = this.editForm().dirty();
      untracked(() => {
        const l = this.loaded();
        if (this.saving()) return; // save() itself updates the store; it re-seeds when done
        if (key !== this.routeKey || (e && !l)) {
          this.routeKey = key;
          this.seed(e);
        } else if (e && l && e.revision !== l.revision && !edited) {
          this.seed(e);
        }
      });
    });
  }

  protected loadLatest(): void {
    this.seed(this.existing());
    // The button leaves the DOM with its banner; continue at the first field.
    this.focusAfterRender(() => this.editForm.name().focusBoundControl());
  }

  /** onInvalid: open the TOTP section if its key is the problem, then focus the first error. */
  private showFirstError(): void {
    if (!this.editForm.totp().valid()) this.totpOpen.set(true);
    this.focusAfterRender(() => focusFirstInvalid(this.editForm));
  }

  private focusAfterRender(fn: () => void): void {
    afterNextRender(fn, { injector: this.injector });
  }

  private seed(e: DecryptedItem | undefined): void {
    const item = e ? structuredClone(e.item) : newItem(this.type() === 'note' ? 'note' : 'login');
    this.loaded.set(e);
    this.conflict.set(false);
    this.base.set(item);
    this.draft.set(toDraft(item));
    this.editForm().reset(); // not dirty, not touched
    this.totpOpen.set(item.type === 'login' && !!item.totp);
  }

  protected usePassword(pw: string): void {
    this.draft.update((d) => ({ ...d, password: pw }));
    this.editForm().markAsDirty();
    this.showGenerator.set(false);
  }

  protected addUrl(): void {
    this.draft.update((d) => ({ ...d, urls: [...d.urls, ''] }));
    this.editForm().markAsDirty();
  }
  protected removeUrl(i: number): void {
    this.draft.update((d) => ({ ...d, urls: d.urls.filter((_, j) => j !== i) }));
    this.editForm().markAsDirty();
  }

  /** Form submission action; runs only when the form is valid. */
  private async save(): Promise<undefined> {
    if (this.saving() || this.deleted()) return;
    this.saving.set(true);
    const clean = fromDraft(this.base(), this.draft());
    try {
      const saved = await this.vault.save(clean, this.loaded());
      this.error.set(undefined);
      this.seed(saved);
      this.toast.show('Saved');
      await this.router.navigate(['/item', saved.id], { replaceUrl: true });
    } catch (e) {
      if (e instanceof ConflictError) {
        this.error.set(undefined); // the conflict banner says what happened now
        // save() synced before throwing, so existing() is the latest version now. Keep the draft
        // on top of it (saving again replaces it; the banner offers to load it instead). If it is
        // gone, keep what was loaded: deleted() then shows its banner, not a blank new item.
        const latest = this.existing();
        if (latest) {
          // A second conflict leaves the banner as it is; say it again.
          if (this.conflict()) this.toast.show('Changed on another device again', { tone: 'error' });
          this.loaded.set(latest);
          this.base.set(structuredClone(latest.item));
          this.conflict.set(true);
        }
      } else {
        const message = 'Could not save. Are you online?';
        this.error.set(message);
        this.announcer.say(message, 'assertive');
        afterNextRender(() => this.saveError()?.nativeElement.scrollIntoView({ block: 'nearest' }), { injector: this.injector });
      }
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
