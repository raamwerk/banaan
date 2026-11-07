import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { bootstrapAdmin, configureBanaanTest } from '../../testing';
import { newItem } from '../../core/model';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { ItemDetail } from './item-detail';

/** AppSec review 2026-11-07 (SECURITY.md §11): reveal state must not follow the user to another item. */
describe('ItemDetail', () => {
  it('re-masks the password and closes the delete confirmation when the item changes', async () => {
    configureBanaanTest();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const session = TestBed.inject(SessionService);
    const vault = TestBed.inject(VaultStore);
    await bootstrapAdmin(session);
    session.acknowledgeRecoveryKit();
    await vault.load();
    const a = await vault.save({ ...newItem('login'), name: 'A', password: 'secret-a' } as never);
    const b = await vault.save({ ...newItem('login'), name: 'B', password: 'secret-b' } as never);

    const fixture = TestBed.createComponent(ItemDetail);
    fixture.componentRef.setInput('id', a.id);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    (el.querySelector('[aria-label="Show password"]') as HTMLButtonElement).click();
    (el.querySelector('[data-testid="delete"]') as HTMLButtonElement | null)?.click();
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="password"]')?.textContent).toContain('secret-a');

    fixture.componentRef.setInput('id', b.id);
    await fixture.whenStable();
    expect(el.querySelector('[data-testid="password"]')?.textContent).not.toContain('secret-b');
    expect(el.querySelector('[data-testid="confirm-delete"]')).toBeNull();
  });
});
