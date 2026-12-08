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
    },
    close() {
      try { db.close(); } catch {}
    }
  };
}

function portalRow(row) {
  return {
    id: String(row.request), at: new Date(row.time * 1000).toISOString(), result: row.result,
    source: 'portal', http: row.http ?? null, duration: row.duration ?? null,
    model: row.metadata?.model || null, estimated: Boolean(row.estimated),
    hasPreview: Boolean(row.metadata?.hasPreview),
    usage: {
      input_tokens: row.input ?? null, output_tokens: row.output ?? null,
      reasoning_output_tokens: row.reasoning ?? null, cached_input_tokens: row.metadata?.cachedTokens ?? null,
      total_tokens: row.measured ?? row.tokens ?? null
    }
  };
}

// Keep the server chart intact. Dismissal only changes this app's journal view.
async function portalReport(session, query, store) {
  const {from, to, filter, search, offset} = query;
  const params = new URLSearchParams({source:session.source, mode:query.mode, result:filter, q:search});
  if (query.mode !== 'now' || query.pinned || Number.isInteger(query.slot)) params.set('start', Math.floor(from/1000));
  if (query.mode === 'hour') params.set('end',Math.floor(to/1000));
  if (Number.isInteger(query.slot)) params.set('slot',query.slot);
  async function page(index) {
    params.set('page',index);
    return session.overview(params);
  }
  const startPage=Math.floor(offset/100);
  const first=await page(startPage);
  // Freeze a rolling window before reading further pages.
  params.set('start',first.start);
  const duration=first.end-first.start;
  const lo=(first.start+(Number.isInteger(query.slot)?Math.ceil(query.slot*duration/60):0))*1000;
  const hi=(Number.isInteger(query.slot)?first.start+Math.ceil((query.slot+1)*duration/60):first.end)*1000;
  const dismissed=store.list(session.scope,lo,hi).filter(r=>r.id.toLowerCase().includes(search.toLowerCase()));
  const filters={...first.counts};
  for(const row of dismissed) {
    filters.all=Math.max(0,filters.all-1);
    filters[row.result]=Math.max(0,(filters[row.result]||0)-1);
  }
  const omitted=new Set(dismissed.filter(r=>filter==='all'||r.result===filter).map(r=>r.id));
  let rows=first.usage;
  if(omitted.size){
    rows=[];let skip=offset;
    for(let i=0;i*100<first.journalCount && rows.length<100;i++){
      const chunk=i===startPage?first:await page(i);
      for(const item of chunk.usage){
        if(omitted.has(String(item.request)))continue;
        if(skip){skip--;continue;}
        rows.push(item);if(rows.length===100)break;
      }
      if(chunk.usage.length<100)break;
    }
  }
  return {scope:session.scope,from:first.start*1000,to:first.end*1000,series:first.series,
    filters,matched:filters[filter],requestCount:first.total,rows:rows.map(portalRow)};
}
module.exports={journalStore,portalReport};
