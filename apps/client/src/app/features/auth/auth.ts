import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { SessionError, SessionService } from '../../core/session.service';
import { measure, type Strength } from '../../core/strength';
import { PlatformService } from '../../core/platform.service';
import { ClipboardService } from '../../core/clipboard.service';
import { Button } from '../../ui/button';
import { Control, Field, Switch } from '../../ui/form';
import { Banner, SecretBlock, Spinner } from '../../ui/layout';
import { StrengthMeter } from '../../ui/strength-meter';
import { Logo } from '../../ui/logo';
import { PasswordInput } from '../../ui/password-input';

type Mode = 'server' | 'setup' | 'signin' | 'register' | 'recover' | 'unlock' | 'kit';

const MESSAGES: Record<SessionError['kind'], string> = {
  'wrong-credentials': 'That didn’t work. Check your username and password.',
  'invalid-username': 'Usernames are 3–64 characters: letters, digits, dot, dash or underscore.',
  offline: 'Can’t reach the server. Check your connection.',
  'rate-limited': 'Too many attempts. Please wait a bit and try again.',
  rejected: 'The server refused this request. Check your code or details.',
  'recovery-key': 'That recovery key isn’t valid. Check for typos.',
  uncertain: 'We couldn’t confirm whether the server saved your account. Store this recovery key, then try signing in with your new password.',
};

/**
 * Everything that happens "inside the peel": choosing a server (native apps), first-admin setup,
 * sign in, invite sign-up, recovery, unlock, and showing the recovery kit once.
 */
@Component({
  selector: 'bn-auth',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, Banner, Button, Control, Field, Logo, PasswordInput, SecretBlock, Spinner, StrengthMeter, Switch],
  templateUrl: './auth.html',
})
export class Auth {
  protected readonly session = inject(SessionService);
  protected readonly platform = inject(PlatformService);
  private readonly clipboard = inject(ClipboardService);

  /** Sub-mode chosen by the user while signed out. */
  private readonly signedOutMode = signal<'signin' | 'register' | 'recover'>('signin');

  protected readonly mode = computed<Mode>(() => {
    if (this.session.pendingRecoveryKit()) return 'kit';
    switch (this.session.state()) {
      case 'server':
        return 'server';
      case 'setup':
        return 'setup';
      case 'locked':
        return this.signedOutMode() === 'recover' ? 'recover' : 'unlock';
      default:
        return this.signedOutMode();
    }
  });

  // form state
  protected readonly serverUrl = signal('');
  protected readonly username = signal('');
  protected readonly password = signal('');
  protected readonly confirm = signal('');
  protected readonly code = signal('');
  protected readonly recoveryKey = signal('');
  protected readonly kitSaved = signal(false);

  protected readonly busy = signal(false);
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly shake = signal(false);
  protected readonly strength = signal<Strength | undefined>(undefined);
  protected readonly needsStrength = computed(() => ['setup', 'register', 'recover'].includes(this.mode()));

  constructor() {
    // Live strength meter for new passwords.
    effect(() => {
      const pw = this.password();
      const user = this.username();
      if (!this.needsStrength()) return;
      void measure(pw, [user]).then((s) => {
        if (this.password() === pw) this.strength.set(s);
      });
    });
    effect(() => {
      const acc = this.session.account();
      if (acc && !this.username()) this.username.set(acc.username);
    });
    effect(() => {
      // Reset transient state when the screen changes.
      this.mode();
      this.error.set(undefined);
      this.password.set('');
      this.confirm.set('');
    });
  }

  protected go(mode: 'signin' | 'register' | 'recover'): void {
    this.signedOutMode.set(mode);
  }

  private readonly newPasswordOk = computed(
    () => !!this.username() && !!this.strength()?.acceptable && this.password() === this.confirm(),
  );

  protected readonly canSubmit = computed((): boolean => {
    if (this.busy()) return false;
    switch (this.mode()) {
      case 'server':
        return /^https:\/\/[^\s/]+/.test(this.serverUrl().trim()) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?/.test(this.serverUrl().trim());
      case 'unlock':
        return this.password().length > 0;
      case 'signin':
        return !!this.username() && !!this.password();
      case 'kit':
        return this.kitSaved();
      case 'setup':
      case 'register':
        return this.newPasswordOk() && !!this.code().trim();
      case 'recover':
        return this.newPasswordOk() && !!this.recoveryKey().trim();
    }
  });

  protected async submit(): Promise<void> {
    if (!this.canSubmit()) return;
    this.busy.set(true);
    this.error.set(undefined);
    try {
      switch (this.mode()) {
        case 'server':
          await this.session.savePreferences({ serverUrl: new URL(this.serverUrl().trim()).origin });
          await this.session.chooseEntry();
          break;
        case 'setup':
          await this.session.register(this.username(), this.password(), { kind: 'bootstrap', token: this.code().trim() });
          break;
        case 'register':
          await this.session.register(this.username(), this.password(), { kind: 'invite', code: this.code().trim() });
          break;
        case 'signin':
          await this.session.login(this.username(), this.password());
          break;
        case 'unlock':
          await this.session.unlock(this.password());
          break;
        case 'recover':
          await this.session.recover(this.username(), this.recoveryKey(), this.password());
          this.signedOutMode.set('signin');
          break;
        case 'kit':
          this.session.acknowledgeRecoveryKit();
          this.kitSaved.set(false);
          break;
      }
      this.password.set('');
      this.confirm.set('');
      this.code.set('');
      this.recoveryKey.set('');
    } catch (e) {
      this.error.set(e instanceof SessionError ? MESSAGES[e.kind] : 'Something went wrong. Please try again.');
      this.shake.set(true);
      setTimeout(() => this.shake.set(false), 450);
    } finally {
      this.busy.set(false);
    }
  }

  protected async copyKit(): Promise<void> {
    const kit = this.session.pendingRecoveryKit();
    if (kit) await this.clipboard.copy(kit, 'Recovery key');
  }

  protected printKit(): void {
    globalThis.print?.();
  }

  protected async signOut(): Promise<void> {
    await this.session.logout();
  }
}
