import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { bootstrapAdmin, configureBanaanTest } from '../../testing';
import { newItem } from '../../core/model';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { Announcer } from '../../ui/announcer';
import { ItemEdit } from './item-edit';

/** UI review 2026-11-10 (H1): a sync must never throw away what the user is typing. */
describe('ItemEdit', () => {
  async function setup() {
    configureBanaanTest();
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const session = TestBed.inject(SessionService);
    const vault = TestBed.inject(VaultStore);
    await bootstrapAdmin(session);
    session.acknowledgeRecoveryKit();
    await vault.load();
    const saved = await vault.save({ ...newItem('login'), name: 'Bank', password: 'secret' } as never);
    const fixture = TestBed.createComponent(ItemEdit);
    fixture.componentRef.setInput('id', saved.id);
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const name = () => el.querySelector<HTMLInputElement>('bn-text-field input')!;
    const type = async (value: string) => {
      name().value = value;
      name().dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    return { vault, saved, fixture, el, name, type };
  }

  it('keeps unsaved edits when a sync brings nothing new', async () => {
    const { vault, fixture, name, type } = await setup();
    expect(name().value).toBe('Bank');
    await type('Bank (work)');
    await vault.sync();
    await fixture.whenStable();
    expect(name().value).toBe('Bank (work)');
  });

  it('keeps edits when the item changed elsewhere; a save asks first, saving again replaces it', async () => {
    const { vault, saved, fixture, el, name, type } = await setup();
    await type('Bank (work)');
    // Another device (same store here) saves a newer revision.
    await vault.save({ ...saved.item, name: 'Bank (remote)' }, saved);
    await fixture.whenStable();
    expect(name().value).toBe('Bank (work)');
    expect(el.querySelector('[data-testid="changed-elsewhere"]')).not.toBeNull();

    const save = () => el.querySelector<HTMLButtonElement>('[data-testid="save"]')!.click();
    save();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(el.querySelector('[data-testid="conflict"]')).not.toBeNull();
    });
    expect(name().value).toBe('Bank (work)'); // nothing typed is lost

    save();
    await vi.waitFor(() => expect(vault.get(saved.id)?.item.name).toBe('Bank (work)'));
  });

  it('picks up a newer version by itself only while nothing was edited; never under the cursor', async () => {
    const { vault, saved, fixture, el, name, type } = await setup();
    const v2 = await vault.save({ ...saved.item, name: 'Bank (v2)' }, saved);
    await fixture.whenStable();
    expect(name().value).toBe('Bank (v2)'); // untouched form follows the newer version

    await type('Bank (work)');
    await type('Bank (v2)'); // back to the stored text, but the user is editing
    await vault.save({ ...v2.item, name: 'Bank (v3)' }, v2);
    await fixture.whenStable();
    expect(name().value).toBe('Bank (v2)');
    expect(el.querySelector('[data-testid="changed-elsewhere"]')).not.toBeNull();
  });

  it('a submit with an invalid key in the collapsed TOTP section opens it and focuses the key', async () => {
    const { fixture, el } = await setup();
    const details = el.querySelector('details')!;
    const totp = details.querySelector('input')!;
    details.open = true;
    totp.value = 'not a key!';
    totp.dispatchEvent(new Event('input'));
    details.open = false;
    details.dispatchEvent(new Event('toggle'));
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('[data-testid="save"]')!.click();
    await fixture.whenStable();
    expect(details.open).toBe(true);
    expect(document.activeElement).toBe(totp);
  });

  it('a submit attempt with an empty name shows why and focuses the field', async () => {
    const { fixture, el, name, type } = await setup();
    await type('   ');
    el.querySelector<HTMLButtonElement>('[data-testid="save"]')!.click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Give it a name.');
    expect(document.activeElement).toBe(name());
  });

  it('a failed save keeps its error up while saving again and announces every failure', async () => {
    const { vault, fixture, el, type } = await setup();
    const say = vi.spyOn(TestBed.inject(Announcer), 'say');
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollIntoView');
    let fail!: (e: Error) => void;
    vi.spyOn(vault, 'save').mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    await type('Bank (work)');
    const save = el.querySelector<HTMLButtonElement>('[data-testid="save"]')!;
    const banner = () => el.querySelector('[data-testid="save-error"]');

    save.click();
    fixture.detectChanges(); // the save is pending: not whenStable
    fail(new Error('offline'));
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(banner()?.textContent).toContain('Could not save');
    });
    save.click();
    fixture.detectChanges(); // the save is pending: not whenStable
    expect(banner()?.textContent).toContain('Could not save'); // still there while saving again
    fail(new Error('offline'));
    await vi.waitFor(() => expect(say.mock.calls.filter(([, p]) => p === 'assertive')).toHaveLength(2));
    expect(banner()?.getAttribute('role')).toBeNull();
    // Next to Save, above the fields: not at the bottom of a long form.
    expect(banner()!.compareDocumentPosition(el.querySelector('bn-card')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // ... and brought into view, in case Enter in a field far below sent the save.
    expect(scroll.mock.contexts).toContain(banner());
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' });
    scroll.mockRestore();
  });
});
