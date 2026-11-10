import { DatePipe } from '@angular/common';
import { Component, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { FormField, form, required, submit } from '@angular/forms/signals';
import { focusFirstInvalid } from '../../ui/fields/focus-first-invalid';
import { API, type InviteInfo, type SessionInfo } from '../../core/api/api';
import { ClipboardService } from '../../core/clipboard.service';
import { KdbxError } from '../../core/import/kdbx-import';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { Button } from '../../ui/button';
import { accept, hint, label, optional, options } from '../../ui/fields/field-metadata';
import { FileField } from '../../ui/fields/file-field';
import { SelectField } from '../../ui/fields/select-field';
import { Icon } from '../../ui/icon';
import { Card } from '../../ui/layout/card';
import { Disclosure } from '../../ui/layout/disclosure';
import { Page } from '../../ui/layout/page';
import { PageHeader } from '../../ui/layout/page-header';
import { Row } from '../../ui/layout/row';
import { SecretBlock } from '../../ui/layout/secret-block';
import { Spinner } from '../../ui/layout/spinner';
import { PasswordField } from '../../ui/fields/password-field';
import { ToastService } from '../../ui/toasts';

const IMPORT_ERRORS: Record<KdbxError['kind'], string> = {
  'invalid-credentials': 'Could not open the KeePass file. Check the password (and key file).',
  'invalid-file': 'This does not look like a valid KeePass (.kdbx) file.',
  unsupported: 'This KeePass file uses an unsupported format or excessive key-derivation settings.',
  'too-large': 'This file is too large to import (limit 64 MiB).',
  timeout: 'Opening the file took too long and was stopped.',
};

/** Settings. Everyday actions on top; everything else lives under "Advanced". */
@Component({
  selector: 'bn-settings',
  imports: [DatePipe, FormField, Button, Card, Disclosure, FileField, Icon, Page, PageHeader, PasswordField, Row, SecretBlock, SelectField, Spinner],
  template: `
    <bn-page>
      <bn-page-header heading="Settings" />

      <bn-card flush>
        <bn-row icon="user">
          <div class="font-semibold">{{ session.account()?.username }}</div>
          <div class="text-sm text-ink-500">{{ session.isAdmin() ? 'Administrator' : 'Member' }} · {{ vault.items().length }} item{{ vault.items().length === 1 ? '' : 's' }}</div>
        </bn-row>
        <bn-row icon="lock">
          Lock Banaan now
          <button bnButton variant="secondary" size="sm" actions class="mr-2" type="button" (click)="session.lock()">Lock</button>
        </bn-row>
      </bn-card>

      <bn-disclosure summary="Advanced" (toggled)="onAdvanced($event)">
        <bn-card heading="Auto-lock">
          <bn-select-field [formField]="autoLockForm" />
        </bn-card>

        <bn-card heading="Import from KeePass" description="Your .kdbx file is opened and re-encrypted on this device. Nothing unencrypted is uploaded.">
          <!-- Deliberately not a <form>: no native submit for the browser to offer "save password" on (AppSec 2026-11-07 L1). -->
          <div class="flex flex-col gap-5">
            <bn-file-field [formField]="importForm.file" />
            <bn-file-field [formField]="importForm.keyFile" />
            <bn-password-field [formField]="importForm.password" />
            @if (importStatus()) {
              <p class="text-sm text-ink-600" role="status">{{ importStatus() }}</p>
            }
            <button bnButton type="button" class="self-start" (click)="startImport()" [disabled]="importing() || !vault.writable()" data-testid="kdbx-import">
              @if (importing()) {
                <bn-spinner />
              } @else {
                <bn-icon name="upload" [small]="true" />
              }
              Import
            </button>
          </div>
        </bn-card>

        <bn-card heading="Signed-in devices">
          <ul class="-mx-5 -mb-5 divide-y divide-ink-900/6 border-t border-ink-900/6">
            @for (s of sessions(); track s.id) {
              <li>
                <bn-row icon="device">
                  <div class="font-medium">
                    {{ s.deviceName }}
                    @if (s.current) {
                      <span class="ml-1 rounded-full bg-stem-100 px-2 py-0.5 text-xs font-semibold text-stem-600">This device</span>
                    }
                  </div>
                  <div class="text-sm text-ink-500">Last active {{ s.lastUsedAt | date: 'medium' }}</div>
                  @if (!s.current) {
                    <button bnButton variant="ghost" size="sm" actions type="button" (click)="revokeSession(s)">Sign out</button>
                  }
                </bn-row>
              </li>
            } @empty {
              <li class="px-5 py-4 text-sm text-ink-500">Loading…</li>
            }
          </ul>
        </bn-card>

        @if (session.isAdmin()) {
          <bn-card heading="Invites" description="Invite codes are single-use. Share them through a channel you trust.">
            @if (newInvite()) {
              <bn-secret-block data-testid="invite-code">{{ newInvite() }}</bn-secret-block>
            }
            <div class="flex flex-wrap gap-2">
              <button bnButton icon="invite" type="button" (click)="createInvite()" data-testid="create-invite">New invite</button>
              @if (newInvite()) {
                <button bnButton variant="secondary" icon="copy" type="button" (click)="copyInvite()">Copy code</button>
              }
            </div>
            @if (invites().length) {
              <ul class="-mx-5 -mb-5 divide-y divide-ink-900/6 border-t border-ink-900/6">
                @for (i of invites(); track i.id) {
                  <li>
                    <bn-row icon="invite">
                      <span class="font-medium">{{ i.used ? 'Used' : 'Open' }}</span>
                      <span class="text-sm text-ink-500"> · expires {{ i.expiresAt | date: 'mediumDate' }}</span>
                      @if (!i.used) {
                        <button bnButton variant="ghost" size="sm" actions type="button" (click)="revokeInvite(i)">Revoke</button>
                      }
                    </bn-row>
                  </li>
                }
              </ul>
            }
          </bn-card>
        }
      </bn-disclosure>

      <div class="flex flex-col items-center gap-3 pt-4">
        <button bnButton variant="ghost" icon="logout" type="button" (click)="signOut()">Sign out of this device</button>
        <p class="text-xs text-ink-400">Banaan · open source (MIT)</p>
      </div>
    </bn-page>
  `,
})
export class Settings {
  protected readonly session = inject(SessionService);
  protected readonly vault = inject(VaultStore);
  private readonly api = inject(API);
  private readonly toast = inject(ToastService);
  private readonly clipboard = inject(ClipboardService);

  protected readonly autoLockChoices = [1, 2, 5, 10, 15, 30, 60];
  protected readonly sessions = signal<SessionInfo[]>([]);
  protected readonly invites = signal<InviteInfo[]>([]);
  protected readonly newInvite = signal<string | undefined>(undefined);
  protected readonly kdbx = signal<{ file: File | null; keyFile: File | null; password: string }>({ file: null, keyFile: null, password: '' });
  protected readonly importForm = form(
    this.kdbx,
    (s) => {
      label(s.file, 'KeePass database (.kdbx)');
      accept(s.file, '.kdbx');
      required(s.file, { message: 'Choose your .kdbx file.' });
      label(s.keyFile, 'Key file');
      optional(s.keyFile);
      label(s.password, 'Database password');
      optional(s.password);
      hint(s.password, 'Leave it empty only if your database has no password.');
    },
  );
  /** The select's value (a string), following the stored preference. */
  protected readonly autoLock = linkedSignal(() => String(this.session.preferences().autoLockMinutes));
  protected readonly autoLockForm = form(this.autoLock, (s) => {
    label(s, 'Lock after inactivity');
    hint(s, 'The mobile app always locks as soon as it goes to the background.');
    options(
      s,
      this.autoLockChoices.map((m) => ({ value: String(m), label: `${m} minute${m === 1 ? '' : 's'}` })),
    );
  });
  protected readonly importing = signal(false);
  protected readonly importStatus = signal<string | undefined>(undefined);

  protected onAdvanced(open: boolean): void {
    if (open) void this.refresh();
  }

  private async refresh(): Promise<void> {
    try {
      this.sessions.set(await this.api.sessions());
      if (this.session.isAdmin()) this.invites.set(await this.api.invites());
    } catch {
      /* offline */
    }
  }

  constructor() {
    // Save when the user picks another value (a no-op when it follows the stored preference).
    effect(() => {
      const value = this.autoLockForm().value();
      untracked(() => void this.saveAutoLock(value));
    });
  }

  private async saveAutoLock(value: string): Promise<void> {
    const minutes = Number(value);
    if (!this.autoLockChoices.includes(minutes) || minutes === this.session.preferences().autoLockMinutes) return;
    try {
      await this.session.savePreferences({ autoLockMinutes: minutes });
      this.toast.show('Auto-lock updated');
    } catch {
      // Never show a lock time that is not in effect.
      this.autoLock.set(String(this.session.preferences().autoLockMinutes));
      this.toast.show('Could not save the auto-lock time', { tone: 'error' });
    }
  }

  /** Signal Forms submission (marks fields touched, runs only when valid) without a native form. */
  protected startImport(): void {
    void submit(this.importForm, { action: () => this.importKdbx(), onInvalid: focusFirstInvalid });
  }

  /** Form submission action; runs only when the form is valid. */
  private async importKdbx(): Promise<undefined> {
    const { file, keyFile, password } = this.kdbx();
    if (!file || this.importing() || !this.vault.writable()) return;
    this.importing.set(true);
    this.importStatus.set('Opening database…');
    try {
      const { imported, skipped } = await this.vault.importKdbx(file, password, keyFile ?? undefined, (done, total) => this.importStatus.set(`Uploading ${done} of ${total}…`));
      this.importStatus.set(`Imported ${imported} item${imported === 1 ? '' : 's'}${skipped ? `, skipped ${skipped}` : ''}.`);
      // Clear every credential, key file included (AppSec 2026-11-07 L2); a failed attempt keeps them for a retry.
      this.kdbx.set({ file: null, keyFile: null, password: '' });
      this.importForm().reset();
      this.toast.show('Import complete');
    } catch (e) {
      this.importStatus.set(e instanceof KdbxError ? IMPORT_ERRORS[e.kind] : 'Import failed. Are you online?');
    } finally {
      this.importing.set(false);
    }
    return undefined;
  }

  protected async revokeSession(s: SessionInfo): Promise<void> {
    await this.api.revokeSession(s.id);
    this.sessions.update((list) => list.filter((x) => x.id !== s.id));
    this.toast.show('Device signed out');
  }

  protected async createInvite(): Promise<void> {
    const inv = await this.api.createInvite(7);
    this.newInvite.set(inv.code);
    await this.refresh();
  }

  protected async copyInvite(): Promise<void> {
    const code = this.newInvite();
    if (code) await this.clipboard.copy(code, 'Invite code');
  }

  protected async revokeInvite(i: InviteInfo): Promise<void> {
    await this.api.revokeInvite(i.id);
    await this.refresh();
  }

  protected async signOut(): Promise<void> {
    await this.session.logout();
  }
}
