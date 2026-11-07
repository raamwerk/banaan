import type { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./features/vault/vault-panes').then((m) => m.VaultPanes),
    children: [
      { path: '', loadComponent: () => import('./features/vault/vault-panes').then((m) => m.VaultIndex) },
      { path: 'item/:id', loadComponent: () => import('./features/vault/item-detail').then((m) => m.ItemDetail) },
      { path: 'item/:id/edit', loadComponent: () => import('./features/vault/item-edit').then((m) => m.ItemEdit) },
      { path: 'new/:type', loadComponent: () => import('./features/vault/item-edit').then((m) => m.ItemEdit) },
    ],
  },
  { path: 'generator', loadComponent: () => import('./features/generator/generator-panel').then((m) => m.GeneratorPage) },
  { path: 'settings', loadComponent: () => import('./features/settings/settings').then((m) => m.Settings) },
  { path: '**', redirectTo: '' },
];
