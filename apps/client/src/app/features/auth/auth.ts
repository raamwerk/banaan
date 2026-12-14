import { Component, Injector, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormField, FormRoot, form, required, submit as submitForm, validate } from '@angular/forms/signals';
import { SessionError, SessionService } from '../../core/session.service';
import { measure, type Strength } from '../../core/strength';
import { PlatformService } from '../../core/platform.service';
import { ClipboardService } from '../../core/clipboard.service';
import { Announcer } from '../../ui/announcer';
import { Button } from '../../ui/button';
import { autocomplete, describedBy, hint, inputMode, inputType, label, mono, placeholder } from '../../ui/fields/field-metadata';
import { focusFirstInvalid } from '../../ui/fields/focus-first-invalid';
import { CheckboxField } from '../../ui/fields/checkbox-field';
import { TextField } from '../../ui/fields/text-field';
import { TextareaField } from '../../ui/fields/textarea-field';
import { Banner } from '../../ui/layout/banner';
import { SecretBlock } from '../../ui/layout/secret-block';
import { Spinner } from '../../ui/layout/spinner';
import { StrengthMeter } from '../../ui/strength-meter';
import { Logo } from '../../ui/logo';
import { PasswordField } from '../../ui/fields/password-field';

type Mode = 'server' | 'setup' | 'signin' | 'register' | 'recover' | 'unlock' | 'kit';

/** HTTPS, or plain HTTP only to this machine (local development). No credentials in the URL. */
export function isServerUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return false;
  }
  if (url.username || url.password || !url.hostname) return false;
  return url.protocol === 'https:' || (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1'));
}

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
  imports: [FormField, FormRoot, Banner, Button, CheckboxField, Logo, PasswordField, SecretBlock, Spinner, StrengthMeter, TextField, TextareaField],
  templateUrl: './auth.html',
})
export class Auth {
  protected readonly session = inject(SessionService);
  private readonly announcer = inject(Announcer);
  protected readonly platform = inject(PlatformService);
  private readonly injector = inject(Injector);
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

  protected readonly busy = signal(false);
  /**
   * A submit attempt waiting for the strength estimate: for which screen and input. It is dropped,
   * not submitted, if the screen or the password/username changes meanwhile.
   */
  private readonly waiting = signal<{ mode: Mode; password: string; username: string } | undefined>(undefined);
  protected readonly checking = computed(() => !!this.waiting());
  /** The strength checker could not be loaded (offline, a new deploy); a keystroke retries. */
  private readonly measureFailed = signal(false);
  private static readonly MEASURE_FAILED = 'Couldn’t check the password’s strength. Check your connection and try again.';
  protected readonly error = signal<string | undefined>(undefined);
  protected readonly shake = signal(false);
  protected readonly needsStrength = computed(() => ['setup', 'register', 'recover'].includes(this.mode()));

  /** Form model. Which fields count depends on the mode; the others are ignored by validation. */
  protected readonly credentials = signal({ serverUrl: '', username: '', password: '', confirm: '', code: '', recoveryKey: '', kitSaved: false });
  /** Last strength estimate (computed asynchronously) and the input it was computed for. */
  private readonly measured = signal<{ password: string; username: string; strength: Strength } | undefined>(undefined);
  /**
   * For display only (meter, hint): the last estimate that arrived, so they don't flicker between
   * a keystroke and the next estimate. Validity always uses `strength()`.
   */
  protected readonly shownStrength = computed(() => (this.credentials().password ? this.measured()?.strength : undefined));
  /** The estimate, only while it still belongs to the current password and username. */
  protected readonly strength = computed(() => {
    const m = this.measured();
    const { password, username } = this.credentials();
    return m && m.password === password && m.username === username ? m.strength : undefined;
  });
  protected readonly authForm = form(
    this.credentials,
    (s) => {
      const inMode = (...modes: Mode[]) => modes.includes(this.mode());

      label(s.serverUrl, 'Server address');
      hint(s.serverUrl, 'Use the address of your own Banaan instance (HTTPS).');
      placeholder(s.serverUrl, 'https://banaan.example.com');
      inputType(s.serverUrl, 'url');
      inputMode(s.serverUrl, 'url');
      label(s.username, 'Username');
      autocomplete(s.username, 'username');
      label(s.code, () => (inMode('setup') ? 'Setup token' : 'Invite code'));
      hint(s.code, () => (inMode('setup') ? 'Shown once when this server was deployed (pnpm cf:setup).' : ''));
      mono(s.code);
      label(s.recoveryKey, 'Recovery key');
      mono(s.recoveryKey);
      label(s.password, () => (inMode('signin', 'unlock') ? 'Master password' : inMode('recover') ? 'New master password' : 'Choose a master password'));
      hint(s.password, () => (this.needsStrength() ? this.shownStrength()?.warning || 'At least 12 characters. A long passphrase is easiest to remember.' : ''));
      autocomplete(s.password, () => (inMode('signin', 'unlock') ? 'current-password' : 'new-password'));
      // The last failure stays readable from the field after the announcement has gone.
      describedBy(s.password, () => (inMode('signin', 'unlock') && this.error() ? 'auth-error' : ''));
      describedBy(s.username, () => (inMode('signin') && this.error() ? 'auth-error' : '')); // e.g. invalid-username
      label(s.confirm, 'Repeat password');
      autocomplete(s.confirm, 'new-password');
      label(s.kitSaved, 'I have stored my recovery key safely');

      // Every rule says how to fix it: the submit button stays enabled, and a submit attempt shows
      // these on the fields and focuses the first one (WCAG 3.3.1 / 3.3.3). Required fields use
      // `required()`, so the control is marked required for assistive tech before any submit.
      required(s.serverUrl, { when: () => inMode('server'), message: 'Enter the full address, starting with https://' });
      required(s.username, {
        when: () => inMode('signin', 'setup', 'register', 'recover'),
        message: () => (inMode('signin', 'recover') ? 'Enter your username.' : 'Choose a username.'),
      });
      required(s.password, {
        when: () => !inMode('server', 'kit'),
        message: () => (inMode('signin', 'unlock') ? 'Enter your master password.' : 'Choose a master password.'),
      });
      required(s.confirm, { when: () => this.needsStrength(), message: 'Repeat the password.' });
      required(s.code, { when: () => inMode('setup', 'register'), message: () => (inMode('setup') ? 'Enter the setup token.' : 'Enter your invite code.') });
      required(s.recoveryKey, { when: () => inMode('recover'), message: 'Enter your recovery key.' });
      required(s.kitSaved, { when: () => inMode('kit'), message: 'Store the recovery key first, then confirm it here.' });

      validate(s.serverUrl, ({ value }) =>
        inMode('server') && value() && !isServerUrl(value()) ? { kind: 'server-url', message: 'Enter the full address, starting with https://' } : undefined,
      );
      validate(s.password, ({ value }) => {
        if (inMode('server', 'kit') || !value()) return undefined;
        // A submit is waiting for this password's estimate: no verdict (and nothing read out) yet.
        if (this.checking()) return { kind: 'pending' };
        if (!this.needsStrength() || this.strength()?.acceptable) return undefined;
        // Validity uses only the estimate for this exact input (SECURITY.md §7). The estimate is
        // asynchronous and goes stale on every keystroke, so the *message* comes from the last one
        // that arrived: it doesn't flicker or get re-announced while typing. While a new estimate
        // is pending after an acceptable one, the error has no message and the hint stays.
        const last = this.measured()?.strength;
        if (!this.strength() && (!last || last.acceptable)) return { kind: 'weak' }; // no verdict yet
        return { kind: 'weak', message: last?.warning || 'This password is too easy to guess.' };
      });
      validate(s.confirm, ({ value, valueOf }) =>
        this.needsStrength() && value() && value() !== valueOf(s.password) ? { kind: 'mismatch', message: 'The passwords don’t match.' } : undefined,
      );
      // Spaces only: required() accepts them, these don't.
      validate(s.code, ({ value }) =>
        inMode('setup', 'register') && value() && !value().trim()
          ? { kind: 'blank', message: inMode('setup') ? 'Enter the setup token.' : 'Enter your invite code.' }
          : undefined,
      );
      validate(s.recoveryKey, ({ value }) => (inMode('recover') && value() && !value().trim() ? { kind: 'blank', message: 'Enter your recovery key.' } : undefined));
    },
    {
      submission: {
        action: () => this.submit(),
        onInvalid: (f) => {
          // Submitted before the strength estimate for this password arrived: wait for it and try
          // again, instead of silently doing nothing (the constructor retries).
          if (this.needsStrength() && this.credentials().password && !this.strength() && this.measureFailed()) {
            // Another field has its own error: show the banner, but move focus to that field so its
            // message is read (not announced over it); the password's 'weak'/'pending' has none.
            const others = f().errorSummary().some((e) => e.kind !== 'weak' && e.kind !== 'pending');
            if (others) {
              this.error.set(Auth.MEASURE_FAILED);
              focusFirstInvalid(f);
            } else this.fail(Auth.MEASURE_FAILED);
          } else if (this.needsStrength() && this.credentials().password && !this.strength()) {
            const { password, username } = this.credentials();
            this.waiting.set({ mode: this.mode(), password, username });
            this.announcer.say('Checking password…', 'polite');
          }
          else focusFirstInvalid(f);
        },
      },
    },
  );

  constructor() {
    // Live strength meter for new passwords.
    effect(() => {
      const pw = this.authForm.password().value();
      const user = this.authForm.username().value();
      if (!this.needsStrength()) return;
      void measure(pw, [user]).then(
        (strength) => {
          this.measureFailed.set(false);
          this.measured.set({ password: pw, username: user, strength });
        },
        () => {
          this.measureFailed.set(true);
          if (untracked(this.waiting)) {
            this.waiting.set(undefined);
            this.fail(Auth.MEASURE_FAILED);
          }
        },
      );
    });
    effect(() => {
      const w = this.waiting();
      if (!w) return;
      const { password, username } = this.credentials();
      if (this.mode() !== w.mode || password !== w.password || username !== w.username) {
        untracked(() => this.waiting.set(undefined)); // changed meanwhile: the user submits again
        return;
      }
      if (!this.strength()) return;
      untracked(() => {
        this.waiting.set(undefined);
        void submitForm(this.authForm);
      });
    });
    effect(() => {
      const acc = this.session.account();
      if (acc && !untracked(this.credentials).username) this.patch({ username: acc.username });
    });
    effect(() => {
      // Reset transient state when the screen changes.
      this.mode();
      untracked(() => {
        this.error.set(undefined);
        this.waiting.set(undefined);
        this.measured.set(undefined);
        this.patch({ password: '', confirm: '', code: '', recoveryKey: '' });
        this.authForm().reset();
      });
    });
  }

  /** Native shells, signed out: the server address is shown and can be corrected. */
  protected readonly showServer = computed(
    () => this.platform.needsServerUrl && !this.session.account() && ['signin', 'register', 'recover', 'setup'].includes(this.mode()),
  );
  /** Not while a sign-in, sign-up or recovery is running (SessionService.changeServer refuses too). */
  protected readonly canChangeServer = computed(() => this.showServer() && !this.busy() && this.session.authInFlight() === 0);

  protected changeServer(): void {
    this.patch({ serverUrl: this.session.preferences().serverUrl ?? '' });
    this.signedOutMode.set('signin');
    this.session.changeServer();
    // The button leaves the DOM with the screen; put focus on the address to correct.
    afterNextRender(() => this.authForm.serverUrl().focusBoundControl(), { injector: this.injector });
  }

  protected go(mode: 'signin' | 'register' | 'recover'): void {
    this.signedOutMode.set(mode);
  }

  private patch(p: Partial<ReturnType<typeof this.credentials>>): void {
    this.credentials.update((c) => ({ ...c, ...p }));
  }

  /** Form submission action; runs only when the form is valid. */
  private async submit(): Promise<undefined> {
    if (this.busy()) return;
    const { serverUrl, username, password, code, recoveryKey } = this.credentials();
    // The error banner stays up while this attempt runs, so a second failure doesn't make it
    // vanish and reappear (layout shift); it goes once the attempt succeeds.
    this.busy.set(true);
    const mode = this.mode();
    try {
      switch (mode) {
        case 'server':
          await this.session.savePreferences({ serverUrl: new URL(serverUrl.trim()).origin });
          await this.session.chooseEntry();
          break;
        case 'setup':
          await this.session.register(username, password, { kind: 'bootstrap', token: code.trim() });
          break;
        case 'register':
          await this.session.register(username, password, { kind: 'invite', code: code.trim() });
          break;
        case 'signin':
          await this.session.login(username, password);
          break;
        case 'unlock':
          await this.session.unlock(password);
          break;
        case 'recover':
          await this.session.recover(username, recoveryKey, password);
          this.signedOutMode.set('signin');
          break;
        case 'kit':
          this.session.acknowledgeRecoveryKit();
          break;
      }
      this.error.set(undefined);
      this.patch({ password: '', confirm: '', code: '', recoveryKey: '', kitSaved: false });
    } catch (e) {
      // The user may have moved to another screen while this ran: don't put its error there.
      if (this.mode() === mode) {
        this.fail(e instanceof SessionError ? MESSAGES[e.kind] : 'Something went wrong. Please try again.');
        this.shake.set(true);
        setTimeout(() => this.shake.set(false), 450);
      }
    } finally {
      this.busy.set(false);
    }
    return undefined;
  }

  /**
   * Shows a form-level error and reads it out. The banner can already show the same text (it stays
   * up during the next attempt), so it is announced every time rather than via role="alert".
   */
  private fail(message: string): void {
    this.error.set(message);
    this.announcer.say(message, 'assertive');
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
