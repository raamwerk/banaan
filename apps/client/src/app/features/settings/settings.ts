import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { API, type InviteInfo, type SessionInfo } from '../../core/api/api';
import { ClipboardService } from '../../core/clipboard.service';
import { KdbxError } from '../../core/import/kdbx-import';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { Icon } from '../../ui/icon';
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
  imports: [DatePipe, FormsModule, Icon, PasswordInput],
  template: `
    <div class="page enter-rise">
      <div class="page-head"><h1>Settings</h1></div>

      <div class="card settings-list">
        <div class="setting">
          <bn-icon name="user" />
          <div class="grow">
            <strong>{{ session.account()?.username }}</strong>
            <p class="muted">{{ session.isAdmin() ? 'Administrator' : 'Member' }} · {{ vault.items().length }} items</p>
          </div>
        </div>
        <div class="setting">
          <bn-icon name="lock" />
          <span class="grow">Lock Banaan now</span>
          <button class="btn btn--quiet" type="button" (click)="session.lock()">Lock</button>
        </div>
      </div>

      <details class="disclosure" (toggle)="onAdvanced($event)">
        <summary><bn-icon name="chevron" [small]="true" /> Advanced</summary>
        <div class="disclosure__body stack">
          <section class="card form-card">
            <h3>Auto-lock</h3>
            <div class="field">
              <label for="autolock">Lock after inactivity</label>
              <div class="input-wrap">
                <select id="autolock" class="grow" [ngModel]="session.preferences().autoLockMinutes" (ngModelChange)="setAutoLock(+$event)">
                  @for (m of autoLockChoices; track m) {
                    <option [value]="m">{{ m }} minute{{ m === 1 ? '' : 's' }}</option>
                  }
                </select>
              </div>
              <span class="field__hint">The mobile app always locks as soon as it goes to the background.</span>
            </div>
          </section>

          <section class="card form-card">
            <h3>Import from KeePass</h3>
            <p class="muted">Your .kdbx file is opened and re-encrypted on this device. Nothing unencrypted is uploaded.</p>
            <div class="field">
              <label for="kdbx">KeePass database (.kdbx)</label>
              <input id="kdbx" type="file" accept=".kdbx" (change)="pick($event, 'file')" data-testid="kdbx-file" />
            </div>
            <div class="field">
              <label for="kdbx-key">Key file (optional)</label>
              <input id="kdbx-key" type="file" (change)="pick($event, 'key')" />
            </div>
            <div class="field">
              <label for="kdbx-pw">Database password</label>
              <bn-password-input inputId="kdbx-pw" [(value)]="kdbxPassword" [required]="false" />
            </div>
            @if (importStatus()) {
              <p class="field__hint" role="status">{{ importStatus() }}</p>
            }
            <button class="btn" type="button" (click)="importKdbx()" [disabled]="!kdbxFile() || importing() || !vault.writable()" data-testid="kdbx-import">
              @if (importing()) {
                <span class="spinner"></span>
              }
              <bn-icon name="upload" [small]="true" /> Import
            </button>
          </section>

          <section class="card form-card">
            <h3>Signed-in devices</h3>
            <ul class="table-list">
              @for (s of sessions(); track s.id) {
                <li>
                  <span class="grow">
                    <strong>{{ s.deviceName }}</strong>
                    @if (s.current) {
                      <span class="muted"> · this device</span>
                    }
                    <br /><span class="muted">Last active {{ s.lastUsedAt | date: 'medium' }}</span>
                  </span>
                  @if (!s.current) {
                    <button class="btn btn--quiet" type="button" (click)="revokeSession(s)">Sign out</button>
                  }
                </li>
              }
            </ul>
          </section>

          @if (session.isAdmin()) {
            <section class="card form-card">
              <h3>Invites</h3>
              <p class="muted">Invite codes are single-use. Share them through a channel you trust.</p>
              @if (newInvite()) {
                <div class="recovery-key" data-testid="invite-code">{{ newInvite() }}</div>
                <button class="btn btn--quiet" type="button" (click)="copyInvite()"><bn-icon name="copy" [small]="true" /> Copy code</button>
              }
              <button class="btn" type="button" (click)="createInvite()" data-testid="create-invite"><bn-icon name="invite" [small]="true" /> New invite</button>
              <ul class="table-list">
                @for (i of invites(); track i.id) {
                  <li>
                    <span class="grow">
                      {{ i.used ? 'Used' : 'Open' }} · <span class="muted">expires {{ i.expiresAt | date: 'mediumDate' }}</span>
                    </span>
                    @if (!i.used) {
                      <button class="btn btn--quiet" type="button" (click)="revokeInvite(i)">Revoke</button>
                    }
                  </li>
                }
              </ul>
            </section>
          }
        </div>
      </details>

      <button class="btn btn--ghost" type="button" (click)="signOut()"><bn-icon name="logout" [small]="true" /> Sign out of this device</button>
      <p class="muted">Banaan · open source (MIT)</p>
    </div>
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
  protected readonly importing = signal(false);
  protected readonly importStatus = signal<string | undefined>(undefined);

  protected onAdvanced(ev: Event): void {
    if ((ev.target as HTMLDetailsElement).open) void this.refresh();
  }

  private async refresh(): Promise<void> {
    try {
      this.sessions.set(await this.api.sessions());
      if (this.session.isAdmin()) this.invites.set(await this.api.invites());
    } catch {
      /* offline */
    }
  }

  protected async setAutoLock(minutes: number): Promise<void> {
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
