'use strict';
const { DatabaseSync } = require('node:sqlite');

function journalStore(file) {
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE IF NOT EXISTS dismissed(scope TEXT, id TEXT, at INTEGER, result TEXT, PRIMARY KEY(scope,id))');
  const insert = db.prepare('INSERT OR IGNORE INTO dismissed VALUES(?,?,?,?)');
  return {
    list(scope, from, to) {
      return db.prepare('SELECT id,at,result FROM dismissed WHERE scope=? AND at>=? AND at<?').all(scope, from, to);
    },
    remove(scope, rows) {
      db.exec('BEGIN');
      try {
        for (const row of rows) insert.run(scope, row.id, Date.parse(row.at), row.result || 'unknown');
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
  };
}

module.exports={journalStore};
