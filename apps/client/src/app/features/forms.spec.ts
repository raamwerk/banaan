import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { configureBanaanTest } from '../testing';
import { SessionService } from '../core/session.service';
import { Auth, isServerUrl } from './auth/auth';
import { GeneratorPanel } from './generator/generator-panel';
import { ItemEdit } from './vault/item-edit';

/** Signal forms: validation and rules that used to be hand-written checks. */
function type(el: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event('input'));
}

describe('signal forms', () => {
  it('generator: the last character set that is on cannot be switched off', async () => {
    configureBanaanTest();
    const fixture = TestBed.createComponent(GeneratorPanel);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const switches = () => Array.from(el.querySelectorAll<HTMLInputElement>('bn-switch input[type=checkbox]')).slice(0, 4);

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

  it('item editor: save needs a name and blocks an invalid TOTP key', async () => {
    configureBanaanTest();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(ItemEdit);
    fixture.componentRef.setInput('type', 'login');
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const save = el.querySelector<HTMLButtonElement>('[data-testid="save"]')!;

    expect(save.disabled).toBe(true);
    type(el.querySelector<HTMLInputElement>('#name')!, 'Banana Bank');
    await fixture.whenStable();
    expect(save.disabled).toBe(false);
    expect(el.querySelector<HTMLInputElement>('#name')!.maxLength).toBe(256);

    const totp = el.querySelector<HTMLInputElement>('#totp')!;
    type(totp, 'not a key!');
    totp.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(save.disabled).toBe(true);
    expect(el.textContent).toContain('This doesn’t look like a valid TOTP key.');
  });

  it('setup: submit stays disabled until the passwords match and the token is filled in', async () => {
    configureBanaanTest();
    await TestBed.inject(SessionService).boot();
    const fixture = TestBed.createComponent(Auth);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const submit = el.querySelector<HTMLButtonElement>('[data-testid="submit"]')!;
    expect(el.textContent).toContain('Welcome to Banaan');

    type(el.querySelector<HTMLInputElement>('#username')!, 'admin');
    type(el.querySelector<HTMLInputElement>('#password')!, 'ripe yellow banana peel orchard');
    const confirm = el.querySelector<HTMLInputElement>('#confirm')!;
    type(confirm, 'ripe yellow banana');
    confirm.dispatchEvent(new Event('blur'));
    // Strength is measured asynchronously.
    await new Promise((r) => setTimeout(r, 300));
    await fixture.whenStable();
    expect(el.textContent).toContain('The passwords don’t match.');
    expect(submit.disabled).toBe(true);

    type(confirm, 'ripe yellow banana peel orchard');
    await fixture.whenStable();
    expect(el.textContent).not.toContain('The passwords don’t match.');
    expect(submit.disabled).toBe(true); // setup token still empty

    type(el.querySelector<HTMLInputElement>('#code')!, 'token');
    await fixture.whenStable();
    expect(submit.disabled).toBe(false);

    // AppSec 2026-11-07 L3: a strength estimate for an earlier password never counts for a new one.
    type(el.querySelector<HTMLInputElement>('#password')!, 'abc');
    type(confirm, 'abc');
    await fixture.whenStable();
    expect(submit.disabled).toBe(true);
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
