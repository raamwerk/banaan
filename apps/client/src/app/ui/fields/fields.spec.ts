import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormField, form, maxLength, required, validate } from '@angular/forms/signals';
import { configureBanaanTest } from '../../testing';
import { Announcer } from '../announcer';
import { CheckboxField } from './checkbox-field';
import { focusFirstInvalid } from './focus-first-invalid';
import { accept, autocomplete, hideLabel, hint, label, mono, optional, options, placeholder } from './field-metadata';
import { FileField } from './file-field';
import { PasswordField } from './password-field';
import { SelectField } from './select-field';
import { SwitchField } from './switch-field';
import { TextField } from './text-field';

@Component({
  imports: [FormField, CheckboxField, FileField, PasswordField, SelectField, SwitchField, TextField],
  template: `
    <bn-text-field [formField]="f.name" />
    <bn-text-field [formField]="f.search" />
    <bn-password-field [formField]="f.secret" />
    <bn-select-field [formField]="f.choice" />
    <bn-switch-field [formField]="f.agree" />
    <bn-checkbox-field [formField]="f.stored" />
    <bn-file-field [formField]="f.file" />
  `,
})
class Host {
  readonly model = signal({ name: '', search: '', secret: '', choice: 'b', agree: false, stored: false, file: null as File | null });
  readonly nameLabel = signal('Name');
  readonly nameOptional = signal(false);
  readonly f = form(this.model, (s) => {
    label(s.name, () => this.nameLabel());
    hint(s.name, 'What to call it.');
    placeholder(s.name, 'e.g. Banana Bank');
    mono(s.name);
    maxLength(s.name, 10, { message: 'Keep it short.' });
    validate(s.name, ({ value }) => (value() === 'bad' ? { kind: 'bad', message: 'Not that one.' } : undefined));
    label(s.search, 'Search');
    hideLabel(s.search);
    label(s.secret, 'Secret');
    hint(s.secret, () => (this.model().secret === 'x' ? 'Too short.' : ''));
    validate(s.secret, ({ value }) => (value() === 'x' ? { kind: 'short', message: 'Too short.' } : undefined));
    optional(s.secret);
    optional(s.name, () => this.nameOptional());
    optional(s.choice);
    required(s.choice); // marked optional but required after all
    label(s.choice, 'Choice');
    options(s.choice, [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ]);
    label(s.agree, 'I agree');
    required(s.agree);
    label(s.stored, 'I stored it');
    required(s.stored, { message: 'Tick it once you stored it.' });
    label(s.file, 'File');
    accept(s.file, '.kdbx');
    autocomplete(s.name, 'nickname');
  });
}

async function setup() {
  configureBanaanTest();
  const fixture = TestBed.createComponent(Host);
  await fixture.whenStable();
  const el: HTMLElement = fixture.nativeElement;
  const labelled = <T extends HTMLElement>(text: string) => {
    const l = Array.from(el.querySelectorAll('label')).find((x) => x.textContent?.replace(/\s+/g, ' ').trim() === text)!;
    return { label: l, control: el.querySelector<T>(`[id="${l.htmlFor}"]`)! };
  };
  return { fixture, el, host: fixture.componentInstance, labelled };
}

describe('*Field controls', () => {
  it('use the generated field name as id and label target, unique per field', async () => {
    const { el, labelled } = await setup();
    const ids = Array.from(el.querySelectorAll('input, select')).map((c) => c.id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    for (const text of ['Name', 'Search', 'Secret (optional)', 'Choice', 'I agree', 'File']) {
      expect(labelled(text).control, text).toBeTruthy();
    }
  });

  it('take label, hint, placeholder, autocomplete, mono and limits from the schema', async () => {
    const { fixture, host, labelled } = await setup();
    const { control } = labelled<HTMLInputElement>('Name');
    expect(control.placeholder).toBe('e.g. Banana Bank');
    expect(control.maxLength).toBe(10);
    expect(control.getAttribute('autocomplete')).toBe('nickname');
    expect(control.getAttribute('spellcheck')).toBe('false');
    expect(control.className).toContain('font-mono');
    const hintEl = fixture.nativeElement.querySelector(`[id="${control.getAttribute('aria-describedby')}"]`);
    expect(hintEl.textContent.trim()).toBe('What to call it.');

    host.nameLabel.set('Title');
    await fixture.whenStable();
    expect(labelled('Title').control).toBe(control);
  });

  it('keep the hint next to the error, describe both (error first) and announce the error on leaving', async () => {
    const { fixture, el, labelled } = await setup();
    const announcer = TestBed.inject(Announcer);
    const { control } = labelled<HTMLInputElement>('Name');
    control.value = 'bad';
    control.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(el.textContent).not.toContain('Not that one.');
    control.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(control.getAttribute('aria-invalid')).toBe('true');
    const [error, hint] = control.getAttribute('aria-describedby')!.split(' ').map((id) => el.querySelector(`[id="${id}"]`)!);
    expect(error?.textContent?.trim()).toBe('Not that one.');
    expect(hint?.textContent?.trim()).toBe('What to call it.'); // the guidance stays visible
    expect(announcer.last()).toEqual({ text: 'Not that one.', politeness: 'assertive' });
  });

  it('mark optional fields after the label, never a required one', async () => {
    const { fixture, host, labelled } = await setup();
    expect(labelled('Secret (optional)').control).toBeTruthy();
    expect(labelled('Choice').control).toBeTruthy(); // required wins over the marker
    host.nameOptional.set(true);
    await fixture.whenStable();
    expect(labelled('Name (optional)').control).toBeTruthy();
  });

  it('show a hint that says the same as the error only once, as the error', async () => {
    const { fixture, el, labelled } = await setup();
    const { control } = labelled<HTMLInputElement>('Secret (optional)');
    control.value = 'x';
    control.dispatchEvent(new Event('input'));
    control.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(el.textContent!.split('Too short.').length - 1).toBe(1);
    expect(control.getAttribute('aria-describedby')).toBe(`${control.id}-error`);
  });

  it('keep a hidden label for assistive technology', async () => {
    const { labelled } = await setup();
    expect(labelled('Search').label.classList).toContain('sr-only');
    expect(labelled('Name').label.classList).not.toContain('sr-only');
  });

  it('checkbox: a submit attempt while unticked marks it invalid, describes the error and focuses it, without an extra announcement', async () => {
    const { fixture, host, el, labelled } = await setup();
    const stored = labelled<HTMLInputElement>('I stored it').control;
    host.f.agree().value.set(true);
    host.f.stored().markAsTouched();
    focusFirstInvalid(host.f);
    await fixture.whenStable();
    expect(stored.getAttribute('aria-invalid')).toBe('true');
    const described = el.querySelector(`[id="${stored.getAttribute('aria-describedby')}"]`);
    expect(described?.textContent?.trim()).toBe('Tick it once you stored it.');
    expect(TestBed.inject(Announcer).last()).toBeUndefined(); // read once, via aria-describedby on focus
    expect(document.activeElement).toBe(stored);
  });

  it('announce errors once: Enter in a field (again too), politely while typing, never for other fields a submit reveals', async () => {
    const { fixture, host, labelled } = await setup();
    const announcer = TestBed.inject(Announcer);
    const name = labelled<HTMLInputElement>('Name').control;
    const typeName = async (v: string) => {
      name.value = v;
      name.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    const submitAttempt = async () => {
      host.f().markAsTouched();
      focusFirstInvalid(host.f);
      await fixture.whenStable();
    };
    name.dispatchEvent(new Event('focus'));
    await typeName('bad');
    await submitAttempt(); // Enter pressed inside Name
    expect(announcer.last()).toEqual({ text: 'Not that one.', politeness: 'assertive' }); // not the other fields' errors

    announcer.last.set(undefined);
    await submitAttempt(); // Enter again, same error
    expect(announcer.last()).toEqual({ text: 'Not that one.', politeness: 'assertive' });

    await typeName('much too long');
    expect(announcer.last()).toEqual({ text: 'Keep it short.', politeness: 'polite' });
  });

  it('a field a submit moved focus to is read once, then says its error again on the next Enter', async () => {
    const { fixture, host, labelled } = await setup();
    const announcer = TestBed.inject(Announcer);
    const stored = labelled<HTMLInputElement>('I stored it').control;
    host.f.agree().value.set(true);
    host.f().markAsTouched();
    focusFirstInvalid(host.f); // submit with the button: focus lands on the checkbox
    await fixture.whenStable();
    expect(document.activeElement).toBe(stored);
    expect(announcer.last()).toBeUndefined(); // read via aria-describedby
    focusFirstInvalid(host.f); // Enter pressed in the checkbox
    await fixture.whenStable();
    expect(announcer.last()).toEqual({ text: 'Tick it once you stored it.', politeness: 'assertive' });
  });

  it('a mouse submit from inside a field and a reset do not count as leaving the field', async () => {
    const { fixture, host, el, labelled } = await setup();
    const announcer = TestBed.inject(Announcer);
    const stored = labelled<HTMLInputElement>('I stored it').control;
    const button = document.createElement('button');
    button.type = 'submit';
    el.appendChild(button);
    button.dispatchEvent(new Event('pointerdown', { bubbles: true })); // pressing Submit with the mouse
    stored.dispatchEvent(new Event('blur'));
    host.f().markAsTouched();
    await fixture.whenStable();
    expect(announcer.last()).toBeUndefined();

    await new Promise((r) => setTimeout(r, 600));
    stored.dispatchEvent(new Event('blur')); // really left
    host.f().reset();
    await fixture.whenStable();
    host.f().markAsTouched();
    await fixture.whenStable();
    expect(announcer.last()).toBeUndefined();
  });

  it('password: never autocompletes by default; select, switch, checkbox and file sync their values', async () => {
    const { fixture, host, labelled } = await setup();
    expect(labelled<HTMLInputElement>('Secret (optional)').control.getAttribute('autocomplete')).toBe('off');

    const select = labelled<HTMLSelectElement>('Choice').control;
    expect(select.value).toBe('b');
    select.value = 'a';
    select.dispatchEvent(new Event('change'));
    labelled<HTMLInputElement>('I agree').control.click();
    const stored = labelled<HTMLInputElement>('I stored it').control;
    expect(stored.type).toBe('checkbox');
    expect(stored.getAttribute('role')).toBeNull(); // a plain checkbox, not a switch
    stored.click();
    const file = labelled<HTMLInputElement>('File').control;
    expect(file.accept).toBe('.kdbx');
    await fixture.whenStable();
    expect(host.model()).toMatchObject({ choice: 'a', agree: true, stored: true, file: null });
    expect(host.f.agree().valid()).toBe(true);
    expect(host.f.stored().valid()).toBe(true);
  });
});
