import Dexie, { type EntityTable } from 'dexie';
import type { Genre, Settings, Task } from '../types/domain';

export type MetaRecord =
  | { key: 'settings'; value: Settings }
  | { key: 'initialized'; value: boolean };

export class MeguriDatabase extends Dexie {
  tasks!: EntityTable<Task, 'id'>;
  genres!: EntityTable<Genre, 'id'>;
  meta!: EntityTable<MetaRecord, 'key'>;

  constructor(name = 'meguri-db') {
    super(name);
    this.version(1).stores({
      tasks: 'id, genreId',
      genres: 'id',
      meta: 'key',
    });
  }
}

export const db = new MeguriDatabase();
