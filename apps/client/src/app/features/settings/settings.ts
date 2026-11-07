import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, linkedSignal, signal } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { API, type InviteInfo, type SessionInfo } from '../../core/api/api';
import { ClipboardService } from '../../core/clipboard.service';
import { KdbxError } from '../../core/import/kdbx-import';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { Button } from '../../ui/button';
import { Control, Field } from '../../ui/form';
import { Icon } from '../../ui/icon';
import { Card, Disclosure, Page, PageHeader, Row, SecretBlock, Spinner } from '../../ui/layout';
import { PasswordInput } from '../../ui/password-input';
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
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, FormField, Button, Card, Control, Disclosure, Field, Icon, Page, PageHeader, PasswordInput, Row, SecretBlock, Spinner],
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
          <bn-field label="Lock after inactivity" for="autolock" hint="The mobile app always locks as soon as it goes to the background.">
            <select bnInput id="autolock" [formField]="autoLockForm" (change)="saveAutoLock()">
              @for (m of autoLockChoices; track m) {
                <option [value]="m">{{ m }} minute{{ m === 1 ? '' : 's' }}</option>
              }
            </select>
          </bn-field>
        </bn-card>

        <bn-card heading="Import from KeePass" description="Your .kdbx file is opened and re-encrypted on this device. Nothing unencrypted is uploaded.">
          <bn-field label="KeePass database (.kdbx)" for="kdbx">
            <input bnInput id="kdbx" type="file" accept=".kdbx" (change)="pick($event, 'file')" data-testid="kdbx-file" />
          </bn-field>
          <bn-field label="Key file (optional)" for="kdbx-key">
            <input bnInput id="kdbx-key" type="file" (change)="pick($event, 'key')" />
          </bn-field>
          <bn-field label="Database password" for="kdbx-pw">
            <bn-password-input inputId="kdbx-pw" [formField]="kdbxPasswordForm" />
          </bn-field>
          @if (importStatus()) {
            <p class="text-sm text-ink-600" role="status">{{ importStatus() }}</p>
          }
          <button bnButton type="button" class="self-start" (click)="importKdbx()" [disabled]="!kdbxFile() || importing() || !vault.writable()" data-testid="kdbx-import">
            @if (importing()) {
              <bn-spinner />
            } @else {
              <bn-icon name="upload" [small]="true" />
            }
            Import
          </button>
        </bn-card>

        <bn-card heading="Signed-in devices">
          <ul class="-mx-5 -mb-5 divide-y divide-ink-900/[0.06] border-t border-ink-900/[0.06]">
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
              <ul class="-mx-5 -mb-5 divide-y divide-ink-900/[0.06] border-t border-ink-900/[0.06]">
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
  protected readonly kdbxFile = signal<File | undefined>(undefined);
  protected readonly kdbxKey = signal<File | undefined>(undefined);
  protected readonly kdbxPassword = signal('');
  protected readonly kdbxPasswordForm = form(this.kdbxPassword);
  /** The select's value (a string), following the stored preference. */
  protected readonly autoLock = linkedSignal(() => String(this.session.preferences().autoLockMinutes));
  protected readonly autoLockForm = form(this.autoLock);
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

  /** Runs on the select's change event, after [formField] synced the value on input. */
  protected async saveAutoLock(): Promise<void> {
    const minutes = Number(this.autoLock());
    if (!this.autoLockChoices.includes(minutes) || minutes === this.session.preferences().autoLockMinutes) return;
    await this.session.savePreferences({ autoLockMinutes: minutes });
    this.toast.show('Auto-lock updated');
  }

  protected pick(ev: Event, which: 'file' | 'key'): void {
    const f = (ev.target as HTMLInputElement).files?.[0];
    (which === 'file' ? this.kdbxFile : this.kdbxKey).set(f);
  }

  protected async importKdbx(): Promise<void> {
    const file = this.kdbxFile();
    if (!file) return;
    this.importing.set(true);
    this.importStatus.set('Opening database…');
    try {
      const { imported, skipped } = await this.vault.importKdbx(file, this.kdbxPassword(), this.kdbxKey(), (done, total) =>
        this.importStatus.set(`Uploading ${done} of ${total}…`),
      );
      this.importStatus.set(`Imported ${imported} item${imported === 1 ? '' : 's'}${skipped ? `, skipped ${skipped}` : ''}.`);
      this.kdbxPassword.set('');
      this.toast.show('Import complete');
    } catch (e) {
      this.importStatus.set(e instanceof KdbxError ? IMPORT_ERRORS[e.kind] : 'Import failed. Are you online?');
    } finally {
      this.importing.set(false);
    }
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
