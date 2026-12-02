/**
 * AntiDeck — search ANY public Archidekt deck (by deck name, commander, a card in the deck, or the owner).
 * Add as a NEW file in Apps Script, e.g. "Archidekt.gs". No key needed.
 * Archidekt allows about 40 requests a minute and returns at most 1,000 decks per search, so results are cached for 10 minutes.
 * Opening / previewing / cloning a found deck uses getArchidektDeck() from Popular.gs, exactly like the "Most Viewed" list does.
 */

var ARCH_UA_ = { 'User-Agent': 'AntiDeck/0.20 (Google Apps Script)', 'Accept': 'application/json' };
var ARCH_ORDER_ = ['-viewCount', '-updatedAt', '-createdAt'];
var ARCH_FORMATS_ = [1, 2, 3, 4, 5, 6, 15]; // Standard, Modern, Commander, Legacy, Vintage, Pauper, Pioneer

function archClean_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n || 80); }

function archPick_(r) { // one search result -> the same short shape the "Most Viewed" list uses
  var o = r.owner, owner = typeof o === 'string' ? o : (o && (o.username || o.name)) || '';
  var cm = (r.commanders || r.commander || []); if (!Array.isArray(cm)) cm = [cm];
  cm = cm.map(function (c) { return typeof c === 'string' ? c : (c && (c.name || (c.card && c.card.name))) || ''; }).filter(Boolean).slice(0, 2);
  return { id: r.id, n: archClean_(r.name, 90) || 'Untitled deck', v: Number(r.viewCount) || 0, o: archClean_(owner, 40), c: Number(r.size) || 0, u: String(r.updatedAt || r.createdAt || ''),
    b: Number(r.edhBracket) || 0, f: r.deckFormat == null ? null : Number(r.deckFormat), cm: cm };
}

/** json: {name, commanderName, cardName, owner, format (Archidekt id), orderBy, page} -> {ok, decks, more, total} */
function archSearch(json) {
  try {
    var q = JSON.parse(json), p = [], page = Math.max(1, Math.min(30, parseInt(q.page, 10) || 1));
    var name = archClean_(q.name), cmd = archClean_(q.commanderName), card = archClean_(q.cardName), owner = archClean_(q.owner, 40);
    if (owner && !/^[A-Za-z0-9_.\- ]+$/.test(owner)) return { ok: false, error: 'That does not look like an Archidekt username.' };
    var fmt = ARCH_FORMATS_.indexOf(parseInt(q.format, 10)) >= 0 ? parseInt(q.format, 10) : 0;
    var order = ARCH_ORDER_.indexOf(q.orderBy) >= 0 ? q.orderBy : '-viewCount';
    if (!name && !cmd && !card && !owner && !fmt) return { ok: false, error: 'Type a deck name, commander, card or owner to search for.' };
    if (name) p.push('name=' + encodeURIComponent(name)); if (cmd) p.push('commanderName=' + encodeURIComponent(cmd)); if (card) p.push('cardName=' + encodeURIComponent(card));
    if (owner) p.push('ownerUsername=' + encodeURIComponent(owner)); if (fmt) p.push('deckFormat=' + fmt);
    p.push('orderBy=' + encodeURIComponent(order), 'page=' + page);
    var key = 'arch:s:' + p.join('&').slice(0, 230), cache = CacheService.getScriptCache(), hit = cache.get(key);
    if (hit) { try { return JSON.parse(hit); } catch (e) {} }
    var res = UrlFetchApp.fetch('https://archidekt.com/api/decks/v3/?' + p.join('&'), { headers: ARCH_UA_, muteHttpExceptions: true });
    var code = res.getResponseCode(); if (code === 429) return { ok: false, error: 'Archidekt says too many searches right now. Wait a minute and try again.' };
    var j; try { j = JSON.parse(res.getContentText()); } catch (e) { j = null; }
    if (code === 404 || (j && j.detail && /not found/i.test(String(j.detail)))) return { ok: true, decks: [], more: false, total: 0 }; // past the last page
    if (code !== 200 || !j || !Array.isArray(j.results)) return { ok: false, error: 'Archidekt did not answer the search (' + code + ').' };
    var decks = j.results.filter(function (r) { return r && r.id && !r.private; }).map(archPick_);
    // Belt and braces: if Archidekt ignored a filter, apply it here so results are never silently unfiltered.
    if (owner) decks = decks.filter(function (d) { return !d.o || d.o.toLowerCase() === owner.toLowerCase(); });
    if (fmt) decks = decks.filter(function (d) { return d.f == null || d.f === fmt; });
    var out = { ok: true, decks: decks, more: !!j.next, total: Number(j.count) || decks.length };
    var s = JSON.stringify(out); if (s.length < 98000) cache.put(key, s, 600);
    return out;
  } catch (e) { return { ok: false, error: archClean_(e && e.message || e, 160) }; }
}

/** Run once from the editor if search results look wrong (unfiltered, empty, or odd): it prints what Archidekt really returns. */
function probeArchidekt() {
  assertOwner_();
  [['name only', { name: 'Muldrotha' }], ['commander', { commanderName: 'Muldrotha, the Gravetide' }], ['card', { cardName: 'Sol Ring', format: 3 }], ['owner', { owner: 'sumneur' }]].forEach(function (t) {
    var p = []; Object.keys(t[1]).forEach(function (k) { var m = { name: 'name', commanderName: 'commanderName', cardName: 'cardName', owner: 'ownerUsername', format: 'deckFormat' }[k]; p.push(m + '=' + encodeURIComponent(t[1][k])); });
    p.push('orderBy=-viewCount', 'page=1'); var r = UrlFetchApp.fetch('https://archidekt.com/api/decks/v3/?' + p.join('&'), { headers: ARCH_UA_, muteHttpExceptions: true });
    var txt = r.getContentText(), j = null; try { j = JSON.parse(txt); } catch (e) {}
    Logger.log('--- ' + t[0] + ' -> HTTP ' + r.getResponseCode() + ' | count=' + (j && j.count) + ' | results=' + (j && j.results && j.results.length));
    if (j && j.results && j.results[0]) { Logger.log('first result keys: ' + Object.keys(j.results[0]).join(', ')); Logger.log('first result: ' + JSON.stringify(j.results[0]).slice(0, 900)); Logger.log('as AntiDeck sees it: ' + JSON.stringify(archPick_(j.results[0]))); }
    else Logger.log('raw: ' + txt.slice(0, 300));
  });
}
