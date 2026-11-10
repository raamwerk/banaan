import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormField, form, maxLength, required, validate } from '@angular/forms/signals';
import { configureBanaanTest } from '../../testing';
import { CheckboxField } from './checkbox-field';
import { focusFirstInvalid } from './focus-first-invalid';
import { accept, autocomplete, hideLabel, hint, label, mono, options, placeholder } from './field-metadata';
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
  readonly f = form(this.model, (s) => {
    label(s.name, () => this.nameLabel());
    hint(s.name, 'What to call it.');
    placeholder(s.name, 'e.g. Banana Bank');
    mono(s.name);
    maxLength(s.name, 10);
    validate(s.name, ({ value }) => (value() === 'bad' ? { kind: 'bad', message: 'Not that one.' } : undefined));
    label(s.search, 'Search');
    hideLabel(s.search);
    label(s.secret, 'Secret');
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
    const l = Array.from(el.querySelectorAll('label')).find((x) => x.textContent?.trim() === text)!;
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
    for (const text of ['Name', 'Search', 'Secret', 'Choice', 'I agree', 'File']) {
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

  it('show the error once touched and point aria-describedby at it', async () => {
    const { fixture, el, labelled } = await setup();
    const { control } = labelled<HTMLInputElement>('Name');
    control.value = 'bad';
    control.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(el.textContent).not.toContain('Not that one.');
    control.dispatchEvent(new Event('blur'));
    await fixture.whenStable();
    expect(control.getAttribute('aria-invalid')).toBe('true');
    const error = el.querySelector(`[id="${control.getAttribute('aria-describedby')}"]`)!;
    expect(error.textContent!.trim()).toBe('Not that one.');
    expect(error.getAttribute('role')).toBe('alert');
  });

  it('keep a hidden label for assistive technology', async () => {
    const { labelled } = await setup();
    expect(labelled('Search').label.classList).toContain('sr-only');
    expect(labelled('Name').label.classList).not.toContain('sr-only');
  });

  it('checkbox: a submit attempt while unticked marks it invalid, describes the error (once, not as an alert) and focuses it', async () => {
    const { fixture, host, el, labelled } = await setup();
    const stored = labelled<HTMLInputElement>('I stored it').control;
    host.f.agree().value.set(true);
    host.f.stored().markAsTouched();
    focusFirstInvalid(host.f);
    await fixture.whenStable();
    expect(stored.getAttribute('aria-invalid')).toBe('true');
    const described = el.querySelector(`[id="${stored.getAttribute('aria-describedby')}"]`);
    expect(described?.textContent?.trim()).toBe('Tick it once you stored it.');
    expect(described?.getAttribute('role')).toBeNull(); // read via aria-describedby on focus, not announced twice
    expect(document.activeElement).toBe(stored);
  });

  it('announce an error as an alert in the field the user is in or has left, not on other fields a submit reveals', async () => {
    const { fixture, host, el, labelled } = await setup();
    const role = (c: HTMLElement) => el.querySelector(`[id="${c.getAttribute('aria-describedby')}"]`)?.getAttribute('role') ?? null;
    const name = labelled<HTMLInputElement>('Name').control;
    const stored = labelled<HTMLInputElement>('I stored it').control;
    name.value = 'bad';
    name.dispatchEvent(new Event('input'));
    name.dispatchEvent(new Event('focus')); // e.g. Enter pressed inside the field
    host.f().markAsTouched(); // what a submit attempt does
    await fixture.whenStable();
    expect(role(name)).toBe('alert');
    expect(role(stored)).toBeNull();

    // After a reset, having left the field earlier no longer counts.
    stored.dispatchEvent(new Event('blur'));
    host.f().reset();
    await fixture.whenStable();
    host.f().markAsTouched();
    await fixture.whenStable();
    expect(role(stored)).toBeNull();
  });

  it('password: never autocompletes by default; select, switch, checkbox and file sync their values', async () => {
    const { fixture, host, labelled } = await setup();
    expect(labelled<HTMLInputElement>('Secret').control.getAttribute('autocomplete')).toBe('off');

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
