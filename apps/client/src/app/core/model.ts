export type { Item, ItemType, LoginItem, NoteItem, VaultMeta } from './model-schema';
import type { Item, ItemType } from './model-schema';

export interface DecryptedItem {
  id: string;
  vaultId: string;
  revision: number;
  item: Item;
}

export interface OpenVault {
  id: string;
  name: string;
  role: 'owner' | 'write' | 'read';
  revision: number;
}

export function newItem(type: ItemType, now = Date.now()): Item {
  const base = { name: '', notes: '', favorite: false, createdAt: now, updatedAt: now };
  return type === 'login'
    ? { ...base, type, username: '', password: '', urls: [], totp: '' }
    : { ...base, type };
}
