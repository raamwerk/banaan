import { Component, ElementRef, afterRenderEffect, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import type { Item, ItemType } from '../../core/model';
import { SessionService } from '../../core/session.service';
import { VaultStore } from '../../core/vault.store';
import { Button, IconButton } from '../../ui/button';
import { hideLabel, icon, inputType, label, placeholder } from '../../ui/fields/field-metadata';
import { FieldSuffix } from '../../ui/fields/field-slots';
import { TextField } from '../../ui/fields/text-field';
import { Icon } from '../../ui/icon';
import { Avatar } from '../../ui/layout/avatar';
import { Banner } from '../../ui/layout/banner';
import { Chip } from '../../ui/layout/chip';
import { EmptyState } from '../../ui/layout/empty-state';

type Filter = 'all' | 'login' | 'note' | 'favorite';

@Component({
  selector: 'bn-vault-list',
  imports: [FormField, RouterLink, RouterLinkActive, Avatar, Banner, Button, Chip, EmptyState, FieldSuffix, Icon, IconButton, TextField],
  // --bn-list-header: the sticky header's height, so a row scrolled into view (focus, Shift+Tab up the
  // list) stops below the header instead of under it (WCAG 2.4.11). Rows also keep clear of the add
  // button at the bottom (scroll-mb: its 3.5rem plus offset; on phones the nav is in html scroll-pb).
  host: { class: 'relative flex min-h-full flex-col', '[style.--bn-list-header.px]': 'headerHeight()' },
  template: `
    <!-- It sticks at the safe-area inset (in the split view its pane already starts below it). On phones its
         title row so tucks under the top bar and the search field stays just below the bar, for any inset. -->
    <div #header class="sticky z-20 flex flex-col gap-3 bg-banana-50/90 px-4 pt-5 pb-1.5 backdrop-blur-lg md:px-6" [class]="pane() ? 'top-0' : 'top-[env(safe-area-inset-top)] md:pt-8'">
      <div class="flex items-center gap-2">
        <h1 class="flex-1 text-2xl font-semibold">Vault</h1>
        <span class="text-sm text-ink-500">{{ vault.items().length }} item{{ vault.items().length === 1 ? '' : 's' }}</span>
      </div>
      <bn-text-field [formField]="search">
        <button
          bnIconButton
          bnFieldSuffix
          icon="filter"
          type="button"
          [class.text-banana-700]="filter() !== 'all'"
          (click)="filterOpen.set(!filterOpen())"
          [attr.aria-expanded]="filterOpen()"
          aria-label="Filter"
        ></button>
      </bn-text-field>
      @if (filterOpen()) {
        <div class="flex animate-rise flex-wrap gap-2" role="group" aria-label="Filter">
          @for (f of filters; track f.value) {
            <button bnChip type="button" [pressed]="filter() === f.value" (click)="filter.set(f.value)">{{ f.label }}</button>
          }
        </div>
      }
    </div>

    <!-- pt-1.5 (taken from the header's pb): room for the first row's ring and its 4 px focus outline, which the sticky header would cover.
         pb: room to scroll the last row clear of the add button (and the bottom nav on phones). -->
    <div class="flex flex-1 flex-col gap-3 px-2 pt-1.5 pb-40 md:px-4 in-data-[layout=compact]:pb-[calc(10rem+env(safe-area-inset-bottom))]" [class]="pane() ? '' : 'md:pb-[calc(6rem+env(safe-area-inset-bottom))]'">
      @if (session.online() === false) {
        <bn-banner class="mx-2" icon="cloud-off">Offline — showing your encrypted copy. Editing is paused.</bn-banner>
      }
      @if (vault.corrupt() > 0) {
        <bn-banner class="mx-2" tone="danger">{{ vault.corrupt() }} item(s) could not be decrypted and are hidden.</bn-banner>
      }

      @if (visible().length) {
        <ul class="flex flex-col gap-0.5" data-testid="item-list">
          @for (i of visible(); track i.id; let idx = $index) {
            <li class="animate-rise [animation-delay:calc(min(var(--i),12)*22ms)]" [style.--i]="idx">
              <a
                class="scroll-mt-[calc(var(--bn-list-header,0px)+0.5rem)] flex in-data-[layout=compact]:scroll-mt-[calc(var(--bn-list-header,0px)+0.5rem-3.5rem)] scroll-mb-24 in-data-[layout=compact]:scroll-mb-16 items-center gap-3 rounded-2xl px-3 py-2.5 transition duration-150 hover:bg-ink-900/4 active:scale-[0.99] aria-[current=page]:bg-banana-100 aria-[current=page]:ring-1 aria-[current=page]:ring-ink-500 forced-colors:aria-[current=page]:outline-2 forced-colors:aria-[current=page]:outline-[CanvasText]"
                [routerLink]="['/item', i.id]"
                routerLinkActive=""
                ariaCurrentWhenActive="page"
              >
                <bn-avatar [name]="i.item.name" [kind]="i.item.type" />
                <span class="flex min-w-0 flex-1 flex-col">
                  <strong class="truncate font-semibold text-ink-900">{{ i.item.name || 'Untitled' }}</strong>
                  <span class="truncate text-sm text-ink-500">{{ subtitle(i.item) }}</span>
                </span>
                @if (i.item.favorite) {
                  <bn-icon name="star" [small]="true" [filled]="true" class="text-banana-500" />
                }
              </a>
            </li>
          }
        </ul>
      } @else if (!vault.loading()) {
        @if (query() || filter() !== 'all') {
          <bn-empty-state icon="search" heading="Nothing matches">Try another search or filter.</bn-empty-state>
        } @else {
          <bn-empty-state icon="key" heading="Your vault is empty">Add your first login with the + button.</bn-empty-state>
        }
      }
    </div>

    @if (vault.writable()) {
      <!-- Menu button: the add button comes first in the DOM (column-reverse keeps it at the bottom), so Tab
           goes add → Login → Secure note. Escape closes the menu and returns focus to it; so does focus moving to
           something outside, so its buttons never sit over a row being tabbed to. -->
      <div
        (focusout)="closeFabIfLeft($event)"
        class="z-30 flex flex-col-reverse items-end gap-2"
        [class]="pane() ? 'sticky bottom-[calc(1.25rem+env(safe-area-inset-bottom))] mt-auto mr-5 self-end' : 'fixed right-[calc(1rem+env(safe-area-inset-right))] bottom-[calc(5.5rem+env(safe-area-inset-bottom))] md:right-[calc(2rem+env(safe-area-inset-right))] md:bottom-[calc(2rem+env(safe-area-inset-bottom))]'"
      >
        <button
          #addButton
          type="button"
          class="grid size-14 cursor-pointer place-items-center rounded-2xl bg-ink-900 text-banana-200 shadow-xl shadow-ink-900/25 transition duration-200 ease-spring hover:bg-ink-800 active:scale-95"
          (click)="fabOpen.set(!fabOpen())"
          (keydown.escape)="closeFab()"
          [attr.aria-expanded]="fabOpen()"
          aria-label="Add item"
          data-testid="add"
        >
          <bn-icon name="plus" class="transition-transform duration-200 ease-spring" [class.rotate-45]="fabOpen()" />
        </button>
        @if (fabOpen()) {
          <button bnButton variant="secondary" icon="key" type="button" class="animate-rise shadow-lg" (click)="create('login')" (keydown.escape)="closeFab()">Login</button>
          <button bnButton variant="secondary" icon="note" type="button" class="animate-rise shadow-lg" (click)="create('note')" (keydown.escape)="closeFab()">Secure note</button>
        }
      </div>
    }
  `,
})
export class VaultList {
  /** Rendered as the left pane next to the detail (expanded layout). */
  readonly pane = input(false);
  protected readonly vault = inject(VaultStore);
  protected readonly session = inject(SessionService);
  private readonly router = inject(Router);
  private readonly header = viewChild.required<ElementRef<HTMLElement>>('header');
  private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');
  protected readonly headerHeight = signal(0);

  constructor() {
    afterRenderEffect((onCleanup) => {
      const header = this.header().nativeElement;
      const observer = new ResizeObserver(() => this.headerHeight.set(header.offsetHeight));
      observer.observe(header);
      onCleanup(() => observer.disconnect());
    });
  }

  protected readonly query = signal('');
  protected readonly search = form(this.query, (s) => {
    label(s, 'Search your vault');
    hideLabel(s);
    placeholder(s, 'Search your vault');
    inputType(s, 'search');
    icon(s, 'search');
  });
  protected readonly filter = signal<Filter>('all');
  protected readonly filterOpen = signal(false);
  protected readonly fabOpen = signal(false);
  protected readonly filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    { value: 'login', label: 'Logins' },
    { value: 'note', label: 'Notes' },
    { value: 'favorite', label: 'Favorites' },
  ];

  protected readonly visible = computed(() => {
    const q = this.query().trim().toLowerCase();
    const f = this.filter();
    return this.vault.sorted().filter(({ item }) => {
      if (f === 'favorite' && !item.favorite) return false;
      if ((f === 'login' || f === 'note') && item.type !== f) return false;
      if (!q) return true;
      const hay = [item.name, item.type === 'login' ? item.username : '', ...(item.type === 'login' ? item.urls : [])]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  });

  protected subtitle(item: Item): string {
    if (item.type === 'note') return 'Secure note';
    if (item.username) return item.username;
    const url = item.urls[0];
    if (!url) return 'Login';
    try {
      return new URL(url).hostname;
    } catch {
      return url;
    }
  }

  /**
   * Only when focus lands on a known element outside: Safari and Firefox on macOS don't focus a clicked
   * button, so a click on a menu item blurs to nothing (relatedTarget null) and must not close the menu.
   */
  protected closeFabIfLeft(e: FocusEvent): void {
    const next = e.relatedTarget;
    if (next instanceof Node && !(e.currentTarget as HTMLElement).contains(next)) this.fabOpen.set(false);
  }

  protected closeFab(): void {
    if (!this.fabOpen()) return;
    this.fabOpen.set(false);
    this.addButton()?.nativeElement.focus();
  }

  protected create(type: ItemType): void {
    this.fabOpen.set(false);
    void this.router.navigate(['/new', type]);
  }
}
