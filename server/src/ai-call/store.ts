import { InMemoryAccessStore } from '../accessStore.js';

export interface CallDataStore {
  available(): Promise<boolean>;
  get<T>(owner: string, key: string): Promise<T | undefined>;
  put<T>(owner: string, key: string, value: T, expiresAt: number): Promise<void>;
  purge(owner: string): Promise<void>;
  atomic<T>(work: () => Promise<T>): Promise<T>;
}

export class InMemoryCallDataStore implements CallDataStore {
  private readonly store = new InMemoryAccessStore();
  available = () => this.store.available();
  get<T>(owner: string, key: string) { return this.store.get<T>(JSON.stringify([owner, key])); }
  put<T>(owner: string, key: string, value: T, expiresAt: number) {
    return this.store.put(JSON.stringify([owner, key]), value, { accountId: owner, expiresAt });
  }
  purge = (owner: string) => this.store.atomic(() => this.store.purge(owner));
  atomic<T>(work: () => Promise<T>) { return this.store.atomic(work); }
}
