'use strict';
const { DatabaseSync } = require('node:sqlite');

function journalStore(file) {
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS dismissed(scope TEXT, id TEXT, at INTEGER, result TEXT, PRIMARY KEY(scope,id));
    CREATE TABLE IF NOT EXISTS seen_local_usage(id TEXT PRIMARY KEY, tokens INTEGER NOT NULL, at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS seen_local_usage_at ON seen_local_usage(at);`);
  const insert = db.prepare('INSERT OR IGNORE INTO dismissed VALUES(?,?,?,?)');
  const insertSeen = db.prepare('INSERT OR IGNORE INTO seen_local_usage VALUES(?,?,?)');
  const sumSplit = db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(CASE WHEN at<? THEN tokens ELSE 0 END),0) AS beforeTotal, COALESCE(SUM(CASE WHEN at>=? THEN tokens ELSE 0 END),0) AS sinceTotal FROM seen_local_usage');
  const sumAll = db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(tokens),0) AS allTotal FROM seen_local_usage');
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
    recordLocalUsage(entries = [], serverSinceMs = null) {
      if (Array.isArray(entries) && entries.length > 0) {
        db.exec('BEGIN');
        try {
          for (const item of entries) {
            if (!Array.isArray(item) || typeof item[0] !== 'string') continue;
            const tok = item[1], atMs = item[2];
            if (Number.isSafeInteger(tok) && tok > 0 && Number.isFinite(atMs)) {
              insertSeen.run(item[0], tok, Math.trunc(atMs));
            }
          }
          db.exec('COMMIT');
        } catch (error) {
          try { db.exec('ROLLBACK'); } catch {}
          throw error;
        }
      }
      if (Number.isFinite(serverSinceMs) && serverSinceMs > 0) {
        const cut = Math.trunc(serverSinceMs);
        const row = sumSplit.get(cut, cut);
        const beforeTotal = Number(row?.beforeTotal || 0);
        const sinceTotal = Number(row?.sinceTotal || 0);
        return { count: Number(row?.count || 0), beforeTotal, sinceTotal, allTotal: beforeTotal + sinceTotal };
      }
      const row = sumAll.get();
      const allTotal = Number(row?.allTotal || 0);
      return { count: Number(row?.count || 0), beforeTotal: allTotal, sinceTotal: 0, allTotal };
    },
    close() {
      try { db.close(); } catch {}
    }
  };
}

function portalRow(row) {
  return {
    id: String(row.request), at: new Date(row.time * 1000).toISOString(), result: row.result,
    source: 'portal', portalSource: row.source || null, http: row.http ?? null, duration: row.duration ?? null,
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
  if (query.trend) params.set('trend',query.trend);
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
  const selected=Number.isInteger(query.slot);
  const bins=query.trend?7:60;
  // Older servers interpret a slot as a sixtieth. Never act on that wrong page.
  if(query.trend && selected && first.series?.success?.length!==bins)throw Error('Máy chủ chưa hỗ trợ mốc lịch.');
  const lo=(first.start+(selected && query.trend!=='cumulative'?Math.ceil(query.slot*duration/bins):0))*1000;
  const hi=(selected?first.start+Math.ceil((query.slot+1)*duration/bins):first.end)*1000;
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
  const mappedRows = rows.map(portalRow);
  const safeTok = (v) => {
    const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v;
    return Number.isSafeInteger(n) && n >= 0 ? n : null;
  };
  let remoteSummary;
  if (first.all || first.last || first.deviceUsed !== undefined || first.sourceMeta) {
    let remoteTotals = null;
    if (first.all && Number(first.all.rows) > 0) {
      const tot = safeTok(first.all.v3 ?? first.all.min3);
      if (tot !== null) {
        remoteTotals = {
          input_tokens: safeTok(first.all.v0 ?? first.all.min0),
          output_tokens: safeTok(first.all.v1 ?? first.all.min1),
          reasoning_output_tokens: safeTok(first.all.v2 ?? first.all.min2),
          total_tokens: tot,
        };
      }
    }
    let remoteLatest = null;
    if (mappedRows.length > 0) {
      remoteLatest = {
        id: mappedRows[0].id,
        at: mappedRows[0].at,
        model: mappedRows[0].model || first.sourceMeta?.model || null,
        effort: first.usage?.[0]?.metadata?.effort || first.sourceMeta?.effort || null,
        usage: mappedRows[0].usage,
      };
    } else if (first.last && safeTok(first.last.v3) !== null) {
      remoteLatest = {
        id: null,
        at: null,
        model: first.sourceMeta?.model || null,
        effort: first.sourceMeta?.effort || null,
        usage: {
          input_tokens: safeTok(first.last.v0),
          output_tokens: safeTok(first.last.v1),
          reasoning_output_tokens: safeTok(first.last.v2),
          total_tokens: safeTok(first.last.v3),
        },
      };
    }
    const devSinceSec = safeTok(first.deviceSince);
    remoteSummary = {
      totals: remoteTotals,
      latest: remoteLatest,
      deviceUsed: safeTok(first.deviceUsed),
      deviceSinceMs: devSinceSec && devSinceSec > 0 ? devSinceSec * 1000 : null,
      source: session.source,
    };
  }
  return {scope:session.scope,from:first.start*1000,to:first.end*1000,series:first.series,
    filters,matched:filters[filter],requestCount:first.total,rows:mappedRows,...(remoteSummary?{remoteSummary}:{})};
}

function reconcilePortalAndLocalRows(remoteView, localRows, query = {}, journalMasks = null) {
  if (!remoteView || !Array.isArray(remoteView.rows) || !Array.isArray(localRows) || localRows.length === 0) {
    return remoteView;
  }
  if ((Number(query.offset) || 0) > 0) return remoteView;
  const winFrom = Number.isFinite(remoteView.from) ? remoteView.from : query.from;
  const winTo = Number.isFinite(remoteView.to) ? remoteView.to : query.to;
  const dismissedIds = new Set(
    (journalMasks?.list ? journalMasks.list(remoteView.scope || 'local', winFrom || 0, winTo || Number.MAX_SAFE_INTEGER) : [])
      .map((r) => String(r.id)),
  );
  const candidates = [];
  const candidateTimes = [];
  for (const lr of localRows) {
    if (!lr || typeof lr.id !== 'string' || dismissedIds.has(lr.id)) continue;
    const t = typeof lr._at === 'number' ? lr._at : Date.parse(lr.at);
    if (!Number.isFinite(t)) continue;
    if (Number.isFinite(winFrom) && t < winFrom) continue;
    if (Number.isFinite(winTo) && t >= winTo) continue;
    candidates.push(lr);
    candidateTimes.push(t);
  }
  if (!candidates.length) return remoteView;

  const matchedLocalIdx = new Set();
  for (const pr of remoteView.rows) {
    const pTime = Date.parse(pr.at);
    if (!Number.isFinite(pTime)) continue;
    const pIn = pr.usage?.input_tokens;
    const pTot = pr.usage?.total_tokens;
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 0; i < candidates.length; i++) {
      if (matchedLocalIdx.has(i)) continue;
      const lr = candidates[i];
      const dt = Math.abs(candidateTimes[i] - pTime);
      if (dt > 25000) continue;
      const lIn = lr.usage?.input_tokens;
      const lTot = lr.usage?.total_tokens;
      let tokDiff = 0;
      if (Number.isSafeInteger(pIn) && Number.isSafeInteger(lIn) && pIn > 0 && lIn > 0) {
        tokDiff = Math.abs(lIn - pIn);
        if (tokDiff > Math.max(4096, pIn * 0.15)) continue;
      } else if (Number.isSafeInteger(pTot) && Number.isSafeInteger(lTot) && pTot > 0 && lTot > 0) {
        tokDiff = Math.abs(lTot - pTot);
        if (tokDiff > Math.max(4096, pTot * 0.2)) continue;
      }
      const score = tokDiff + dt / 250;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1) matchedLocalIdx.add(bestIdx);
  }

  const unmatchedLocal = candidates
    .filter((_, idx) => !matchedLocalIdx.has(idx))
    .map((lr) => ({
      ...lr,
      result: lr.result === 'error' ? 'error' : 'success',
      source: 'local-direct',
      portalSource: 'direct-unproxied',
      bypassedProxy: true,
    }));
  if (!unmatchedLocal.length) return remoteView;

  const mergedRows = [...remoteView.rows, ...unmatchedLocal]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || String(b.id).localeCompare(String(a.id)));
  const nextFilters = remoteView.filters ? { ...remoteView.filters } : null;
  if (nextFilters) {
    for (const ur of unmatchedLocal) {
      nextFilters.all = (nextFilters.all || 0) + 1;
      const rk = ur.result === 'error' ? 'error' : 'success';
      nextFilters[rk] = (nextFilters[rk] || 0) + 1;
    }
  }
  const filterKey = query.filter || 'all';
  const addedForFilter = unmatchedLocal.filter((ur) => filterKey === 'all' || ur.result === filterKey).length;
  return {
    ...remoteView,
    ...(nextFilters ? { filters: nextFilters } : {}),
    matched: (Number(remoteView.matched) || remoteView.rows.length) + addedForFilter,
    requestCount: (Number(remoteView.requestCount) || 0) + unmatchedLocal.length,
    rows: mergedRows.slice(0, 100),
  };
}

function mergeUsageReport({ local = {}, remote = null, query = {}, journalMasks = null, proxyState = null } = {}) {
  const { newLedgerRows, ...cleanLocal } = local;
  const remoteSummary = remote?.remoteSummary || null;
  const rawServerUsed = [remoteSummary?.deviceUsed, proxyState?.deviceUsed, proxyState?.used]
    .find((v) => Number.isSafeInteger(v) && v >= 0) ?? null;
  const serverSinceMs = [remoteSummary?.deviceSinceMs, proxyState?.deviceSinceMs]
    .find((v) => Number.isFinite(v) && v > 0) ?? null;
  const ledger = journalMasks?.recordLocalUsage
    ? journalMasks.recordLocalUsage(newLedgerRows || [], serverSinceMs)
    : null;
  const hasLocal = ledger ? ledger.count > 0 : Number.isSafeInteger(cleanLocal.allTimeTotal);
  const localAll = ledger && ledger.count > 0 ? ledger.allTotal : (cleanLocal.allTimeTotal ?? 0);

  let allTimeTotal = null;
  if (rawServerUsed !== null && rawServerUsed > 0) {
    if (serverSinceMs !== null && ledger) {
      allTimeTotal = ledger.beforeTotal + Math.max(ledger.sinceTotal, rawServerUsed);
    } else {
      allTimeTotal = Math.max(localAll, rawServerUsed);
    }
  } else if (hasLocal) {
    allTimeTotal = localAll;
  } else if (rawServerUsed === 0 && proxyState?.linked) {
    allTimeTotal = 0;
  }
  if (Number.isSafeInteger(cleanLocal.allTimeTotal) && (allTimeTotal === null || cleanLocal.allTimeTotal > allTimeTotal)) {
    allTimeTotal = cleanLocal.allTimeTotal;
  }

  const lTot = cleanLocal.totals?.total_tokens;
  const rTot = remoteSummary?.totals?.total_tokens;
  const totals = (rTot != null && (lTot == null || rTot > lTot)) ? remoteSummary.totals : cleanLocal.totals;

  const lAt = cleanLocal.latest?.at ? Date.parse(cleanLocal.latest.at) : -1;
  const rAt = remoteSummary?.latest?.at ? Date.parse(remoteSummary.latest.at) : 0;
  let latest = cleanLocal.latest || null;
  if ((!latest || rAt > lAt) && remoteSummary?.latest) {
    latest = remoteSummary.latest;
  } else if (latest && remoteSummary?.latest) {
    latest = {
      ...latest,
      model: latest.model || remoteSummary.latest.model || null,
      effort: latest.effort || remoteSummary.latest.effort || null,
    };
  }

  let remoteView = null;
  if (remote && remote.rows !== undefined) {
    const { remoteSummary: _omit, ...rest } = remote;
    remoteView = reconcilePortalAndLocalRows(rest, cleanLocal.rows, query, journalMasks);
  }
  return {
    ...cleanLocal,
    scope: 'local',
    from: query.from,
    to: query.to,
    ...(remoteView || {}),
    totals,
    latest,
    allTimeTotal,
  };
}

module.exports={journalStore,portalReport,mergeUsageReport};
