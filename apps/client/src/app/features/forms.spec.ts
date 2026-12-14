import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MOCK_BOOTSTRAP_TOKEN } from '../core/api/mock-api';
import { configureBanaanTest } from '../testing';
import { SessionService } from '../core/session.service';
import { Announcer } from '../ui/announcer';
import { Auth, isServerUrl } from './auth/auth';
import { GeneratorPanel } from './generator/generator-panel';
import { Settings } from './settings/settings';
import { ItemEdit } from './vault/item-edit';

/** Signal forms: validation and rules that used to be hand-written checks. */
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

/** The control a visible or visually hidden label points at (labels are the public handle; ids are generated). */
function byLabel<T extends HTMLElement = HTMLInputElement>(root: HTMLElement, text: string): T {
  const label = Array.from(root.querySelectorAll('label')).find((l) => l.textContent?.replace(/\s+/g, ' ').trim() === text);
  if (!label) throw new Error(`No label "${text}"`);
  const control = root.querySelector<T>(`[id="${label.htmlFor}"]`);
  if (!control) throw new Error(`Label "${text}" points at nothing`);
  return control;
}

describe('signal forms', () => {
  it('generator: the last character set that is on cannot be switched off', async () => {
    configureBanaanTest();
    const fixture = TestBed.createComponent(GeneratorPanel);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const switches = () => Array.from(el.querySelectorAll<HTMLInputElement>('bn-switch-field input[type=checkbox]')).slice(0, 4);

    expect(switches().every((s) => !s.disabled)).toBe(true);
    for (const s of switches().slice(0, 3)) {
      s.click();
      await fixture.whenStable();
    }
    expect(switches().map((s) => [s.checked, s.disabled])).toEqual([
      [false, false],
      [false, false],
      [false, false],
      [true, true], // symbols: the last set on
    ]);
    // Generation is async (crypto engine); the shown password follows the latest options.
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="generated"]')?.textContent?.trim()).toMatch(/^[^a-zA-Z0-9]+$/);
    });
  });

  it('item editor: save needs a name and rejects an invalid TOTP key, saying why', async () => {
    configureBanaanTest();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ItemEdit);
    fixture.componentRef.setInput('type', 'login');
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const save = el.querySelector<HTMLButtonElement>('[data-testid="save"]')!;

    // UI review 2026-11-10 (H2): never silently disabled; a submit attempt explains and focuses.
    expect(save.disabled).toBe(false);
    save.click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Give it a name.');
    expect(document.activeElement).toBe(byLabel(el, 'Name'));
    type(byLabel(el, 'Name'), 'Banana Bank');
    await fixture.whenStable();
    expect(el.textContent).not.toContain('Give it a name.');
    expect(byLabel(el, 'Name').maxLength).toBe(256);

    const totp = byLabel(el, 'Setup key or otpauth:// link (optional)');
    type(totp, 'not a key!');
    totp.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(el.textContent).toContain('This doesn’t look like a valid TOTP key.');
    expect(fixture.componentInstance['editForm']().valid()).toBe(false);
  });

  it('setup: the form is valid only once the passwords match and the token is filled in', async () => {
    configureBanaanTest();
    await TestBed.inject(SessionService).boot();
    const fixture = TestBed.createComponent(Auth);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const submit = el.querySelector<HTMLButtonElement>('[data-testid="submit"]')!;
    const valid = () => fixture.componentInstance['authForm']().valid();
    expect(el.textContent).toContain('Welcome to Banaan');

    // UI review 2026-11-10 (H2): submit stays enabled; an attempt shows every rule's message.
    expect(submit.disabled).toBe(false);
    submit.click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Choose a username.');
    expect(el.textContent).toContain('Enter the setup token.');
    expect(document.activeElement).toBe(byLabel(el, 'Username'));

    type(byLabel(el, 'Username'), 'admin');
    type(byLabel(el, 'Choose a master password'), 'ripe yellow banana peel orchard');
    const confirm = byLabel(el, 'Repeat password');
    type(confirm, 'ripe yellow banana');
    confirm.dispatchEvent(new Event('blur'));
    // Strength is measured asynchronously.
    await new Promise((r) => setTimeout(r, 300));
    await fixture.whenStable();
    expect(el.textContent).toContain('The passwords don’t match.');
    expect(valid()).toBe(false);

    type(confirm, 'ripe yellow banana peel orchard');
    await fixture.whenStable();
    expect(el.textContent).not.toContain('The passwords don’t match.');
    expect(valid()).toBe(false); // setup token still empty

    type(byLabel(el, 'Setup token'), 'token');
    await fixture.whenStable();
    expect(valid()).toBe(true);

    // AppSec 2026-11-07 L3: a strength estimate for an earlier password never counts for a new one.
    type(byLabel(el, 'Choose a master password'), 'abc');
    type(confirm, 'abc');
    await fixture.whenStable();
    expect(valid()).toBe(false);
  });

  it('setup: an empty confirmation and a token of only spaces each block the submit with their own message', async () => {
    configureBanaanTest();
    await TestBed.inject(SessionService).boot();
    const fixture = TestBed.createComponent(Auth);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const valid = () => fixture.componentInstance['authForm']().valid();
    expect(byLabel(el, 'Repeat password').required).toBe(true); // announced as required before any submit

    type(byLabel(el, 'Username'), 'admin');
    type(byLabel(el, 'Choose a master password'), 'ripe yellow banana peel orchard');
    type(byLabel(el, 'Setup token'), '   ');
    await new Promise((r) => setTimeout(r, 300));
    el.querySelector<HTMLButtonElement>('[data-testid="submit"]')!.click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Enter the setup token.');
    expect(el.textContent).toContain('Repeat the password.');
    expect(valid()).toBe(false);

    type(byLabel(el, 'Setup token'), 'token');
    type(byLabel(el, 'Repeat password'), 'ripe yellow banana peel orchard');
    await fixture.whenStable();
    expect(valid()).toBe(true);
  });

  it('setup: a submit before the strength estimate arrived waits for it and then goes through', async () => {
    configureBanaanTest();
    const session = TestBed.inject(SessionService);
    await session.boot();
    const fixture = TestBed.createComponent(Auth);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const submit = el.querySelector<HTMLButtonElement>('[data-testid="submit"]')!;
    type(byLabel(el, 'Username'), 'admin');
    type(byLabel(el, 'Setup token'), MOCK_BOOTSTRAP_TOKEN);
    type(byLabel(el, 'Choose a master password'), 'ripe yellow banana peel orchard');
    type(byLabel(el, 'Repeat password'), 'ripe yellow banana peel orchard');
    submit.click(); // no wait: the estimate is still running
    fixture.detectChanges();
    expect(submit.textContent).toContain('Checking password…');
    await vi.waitFor(() => expect(session.pendingRecoveryKit()).toBeTruthy(), { timeout: 15000 });
  });

  it('an invalid submit focuses the first error on screen, not the first in the model', async () => {
    configureBanaanTest();
    await TestBed.inject(SessionService).boot();
    const fixture = TestBed.createComponent(Auth);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    document.body.appendChild(el); // focus and document order need a connected element
    try {
      type(byLabel(el, 'Username'), 'admin');
      // The setup token sits above the password on screen but after it in the form model.
      el.querySelector<HTMLButtonElement>('[data-testid="submit"]')!.click();
      await vi.waitFor(() => expect(document.activeElement).toBe(byLabel(el, 'Setup token')));
    } finally {
      el.remove();
    }
  });

  it('a repeated identical failure keeps the error up during the retry and announces it again', async () => {
    configureBanaanTest();
    await TestBed.inject(SessionService).boot();
    const say = vi.spyOn(TestBed.inject(Announcer), 'say');
    const fixture = TestBed.createComponent(Auth);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const submit = el.querySelector<HTMLButtonElement>('[data-testid="submit"]')!;
    type(byLabel(el, 'Username'), 'admin');
    type(byLabel(el, 'Setup token'), 'not-the-setup-token');
    type(byLabel(el, 'Choose a master password'), 'ripe yellow banana peel orchard');
    type(byLabel(el, 'Repeat password'), 'ripe yellow banana peel orchard');
    const banner = () => el.querySelector('[data-testid="auth-error"]');
    const failed = () => say.mock.calls.filter(([, politeness]) => politeness === 'assertive');

    submit.click(); // goes through once the strength estimate is in
    await vi.waitFor(() => expect(failed()).toHaveLength(1), { timeout: 15000 });
    await fixture.whenStable();
    const message = banner()?.textContent?.trim();
    expect(message).toBeTruthy();
    expect(banner()?.getAttribute('role')).toBeNull(); // announced by the announcer, not as an alert

    submit.click();
    fixture.detectChanges();
    expect(banner()?.textContent?.trim()).toBe(message); // still there while the retry runs
    await vi.waitFor(() => expect(failed()).toHaveLength(2), { timeout: 15000 });
    expect(failed().map(([text]) => text)).toEqual([message, message]);
  });

  it('setup: typing on in a touched strong password never flashes the weak-password alert', async () => {
    configureBanaanTest();
    await TestBed.inject(SessionService).boot();
    const fixture = TestBed.createComponent(Auth);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const pw = byLabel(el, 'Choose a master password');
    type(pw, 'ripe yellow banana peel orchard');
    pw.dispatchEvent(new Event('blur'));
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(el.textContent).toContain('Password strength:');
    });
    // The estimate for the new value is pending right after this keystroke (UI review FIX-1).
    type(pw, 'ripe yellow banana peel orchards');
    fixture.detectChanges(); // render now, before the new estimate arrives
    expect(fixture.componentInstance['strength']()).toBeUndefined();
    expect(el.textContent).not.toContain('too easy to guess');
  });

  it('settings: picking another auto-lock time saves it', async () => {
    configureBanaanTest();
    const session = TestBed.inject(SessionService);
    await session.boot();
    const fixture = TestBed.createComponent(Settings);
    await fixture.whenStable();
    expect(session.preferences().autoLockMinutes).toBe(5);
    fixture.componentInstance['autoLockForm']().value.set('15');
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(session.preferences().autoLockMinutes).toBe(15);
    });
  });

  it('server address: HTTPS, or HTTP only to this machine (AppSec 2026-11-07 L1)', () => {
    for (const ok of ['https://banaan.example.com', ' https://banaan.example.com/ ', 'http://localhost:8787', 'http://127.0.0.1']) {
      expect(isServerUrl(ok), ok).toBe(true);
    }
    for (const bad of ['http://localhost.evil.example', 'http://localhost@evil.example', 'https://user:pw@banaan.example.com', 'http://banaan.example.com', 'ftp://localhost', 'banaan.example.com', '']) {
      expect(isServerUrl(bad), bad).toBe(false);
    }
  });
});
