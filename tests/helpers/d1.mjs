import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';

/** Execute the shipped migrations and actual SQL, using the D1 response shape. */
export function testDatabase() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON');
  const directory = new URL('../../drizzle/', import.meta.url);
  for (const filename of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
    sqlite.exec(readFileSync(new URL(filename, directory), 'utf8'));
  }
  const db = {
    sqlite,
    prepare(sql) {
      const wrapper = values => {
        const execute = () => {
          const results = sqlite.prepare(sql).all(...values);
          const changes = Number(sqlite.prepare('SELECT changes() AS count').get().count);
          return { success: true, results, meta: { changes, duration: 0, last_row_id: 0, changed_db: changes > 0 } };
        };
        return {
          bind(...next) { return wrapper(next); },
          async first(column) {
            const row = sqlite.prepare(sql).get(...values) ?? null;
            return column && row ? row[column] : row;
          },
          async all() { return execute(); },
          async run() { return execute(); },
          async raw() { return execute().results.map(row => Object.values(row)); },
          _execute: execute,
        };
      };
      return wrapper([]);
    },
    async batch(statements) {
      sqlite.exec('BEGIN');
      try {
        const results = statements.map(statement => statement._execute());
        sqlite.exec('COMMIT');
        return results;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
    close() { sqlite.close(); },
  };
  return db;
}
