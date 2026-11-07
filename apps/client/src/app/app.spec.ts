import { TestBed } from '@angular/core/testing';
import { provideRouter, withHashLocation } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { safeHttpUrl } from './features/vault/item-detail';
import { configureBanaanTest } from './testing';

describe('App', () => {
  beforeEach(() => {
    configureBanaanTest();
    TestBed.configureTestingModule({ providers: [provideRouter(routes, withHashLocation())] });
  });

  it('boots into the locked peel with the first-admin setup screen', async () => {
    const fixture = TestBed.createComponent(App);
    await new Promise((r) => setTimeout(r, 50));
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    expect(document.documentElement.hasAttribute('data-locked')).toBe(true);
    expect(el.querySelector('.peel')?.classList.contains('peel--open')).toBe(false);
    expect(el.textContent).toContain('Welcome to Banaan');
    // No vault UI exists while locked.
    expect(el.querySelector('bn-shell')).toBeNull();
  });
});

describe('safeHttpUrl', () => {
  it('only allows http(s)', () => {
    expect(safeHttpUrl('https://example.com/x')).toBe('https://example.com/x');
    expect(safeHttpUrl('example.com')).toBe('https://example.com/');
    expect(safeHttpUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeHttpUrl('data:text/html,hi')).toBeUndefined();
    expect(safeHttpUrl('file:///etc/passwd')).toBeUndefined();
  });
});
