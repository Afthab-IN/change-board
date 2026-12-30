/** Browser storage: every change lives in IndexedDB so the demo keeps your edits across reloads. */
import Dexie, { type Table } from 'dexie';
import type { Change } from '../domain/types';

export interface SettingRecord {
  key: string;
  value: string | boolean;
}

class ChangeBoardDb extends Dexie {
  changes!: Table<Change, string>;
  settings!: Table<SettingRecord, string>;

  constructor() {
    super('change-board');
    this.version(1).stores({ changes: 'id, status', settings: 'key' });
  }
}

export const db = new ChangeBoardDb();
