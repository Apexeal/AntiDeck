/**
 * AntiDeck — extra card games: Yu-Gi-Oh! (YGOPRODeck data + banlist), One Piece (optcgapi.com),
 * TCG Price Lookup (images/prices, optional key), Limitless TCG (popular Pokémon decks).
 * Add as a NEW file in Apps Script, e.g. "Tcg.gs". Everything is cached to stay inside each site's limits.
 *
 * Script Properties (Project Settings):
 *   TCGPL_API_KEY   optional. Free key from tcgpricelookup.com — gives real Yu-Gi-Oh! card images and a
 *                   fallback for Pokémon cards that TCGdex is missing. Without it the app still works.
 */

var TCG_UA_ = { 'User-Agent': 'AntiDeck/0.19 (Google Apps Script)', 'Accept': 'application/json' };
var TCG_HTML_UA_ = { 'User-Agent': 'Mozilla/5.0 (compatible; AntiDeck/0.19)', 'Accept': 'text/html' };

function tcgFetch_(url, headers) {
  try {
    var r = UrlFetchApp.fetch(url, { headers: headers || TCG_UA_, muteHttpExceptions: true, followRedirects: true });
    return { code: r.getResponseCode(), text: r.getContentText() };
  } catch (e) { return { code: 0, text: '' }; }
}
function tcgJson_(url, headers) { var r = tcgFetch_(url, headers); if (r.code !== 200) return null; try { return JSON.parse(r.text); } catch (e) { return null; } }
function tcgCached_(key, ttl, build) {
  var c = CacheService.getScriptCache(), hit = c.get(key);
  if (hit) { try { return JSON.parse(hit); } catch (e) {} }
  var out = build();
  if (out && out.ok) { var s = JSON.stringify(out); if (s.length < 98000) c.put(key, s, ttl); }
  return out;
}
var tcgEnc_ = encodeURIComponent;
function tcgStr_(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').slice(0, n || 60); }

// =============================== YU-GI-OH! (YGOPRODeck: data only, no images) ===============================
var YGO_BASE_ = 'https://db.ygoprodeck.com/api/v7/cardinfo.php';
function ygoSlim_(c) {
  var pr = (c.card_prices && c.card_prices[0]) || {};
  return { id: c.id, n: c.name, t: c.type, f: c.frameType, d: tcgStr_(c.desc, 700), a: c.atk, df: c.def, l: c.level, r: c.race, at: c.attribute, ar: c.archetype || '', lk: c.linkval, sc: c.scale,
    b: (c.banlist_info && c.banlist_info.ban_tcg) || '', p: Number(pr.tcgplayer_price) || Number(pr.cardmarket_price) || 0,
    s: (c.card_sets || []).slice(0, 12).map(function (s) { return { n: s.set_name, c: s.set_code, r: s.set_rarity_code || s.set_rarity, p: Number(s.set_price) || 0 }; }) };
}
/** json: {fname, type, attribute, race, level, archetype, ban:'Banned|Limited|Semi-Limited', offset} -> {ok, cards, more} */
function ygoSearch(json) {
  try {
    var q = JSON.parse(json), p = [], ban = ['Banned', 'Limited', 'Semi-Limited'].indexOf(q.ban) >= 0 ? q.ban : '';
    [['fname', 'fname', 60], ['type', 'type', 40], ['attribute', 'attribute', 20], ['race', 'race', 30], ['archetype', 'archetype', 50]].forEach(function (k) { if (q[k[0]]) p.push(k[1] + '=' + tcgEnc_(tcgStr_(q[k[0]], k[2]))); });
    if (q.level !== '' && q.level != null && !isNaN(Number(q.level))) p.push('level=' + Math.max(0, Math.min(13, Number(q.level))));
    var offset = Math.max(0, parseInt(q.offset, 10) || 0), num = ban ? 300 : 40;
    p.push('sort=name'); if (ban) p.push('banlist=tcg'); p.push('num=' + num, 'offset=' + (ban ? 0 : offset));
    if (!ban && p.length <= 3) return { ok: false, error: 'Add at least one filter.' };
    return tcgCached_('ygo:s:' + p.join('&').slice(0, 220), 21600, function () {
      var r = tcgFetch_(YGO_BASE_ + '?' + p.join('&'));
      if (r.code === 400) return { ok: true, cards: [], more: false };
      var j; try { j = JSON.parse(r.text); } catch (e) { j = null; }
      if (r.code !== 200 || !j || !j.data) return { ok: false, error: 'YGOPRODeck did not answer (' + r.code + ').' };
      var cards = j.data.map(ygoSlim_); if (ban) cards = cards.filter(function (c) { return c.b === ban; });
      return { ok: true, cards: cards, more: !ban && !!(j.meta && Number(j.meta.rows_remaining) > 0) };
    });
  } catch (e) { return { ok: false, error: tcgStr_(e && e.message || e, 160) }; }
}
/** json: {names:[...]} or {ids:[...]} -> {ok, cards, missing} */
function ygoLookup(json) {
  try {
    var q = JSON.parse(json), cards = [], missing = [];
    if (q.ids && q.ids.length) {
      var ids = q.ids.map(function (x) { return parseInt(x, 10); }).filter(function (x) { return x > 0; }).slice(0, 120);
      for (var i = 0; i < ids.length; i += 40) {
        var j = tcgJson_(YGO_BASE_ + '?id=' + ids.slice(i, i + 40).join(','));
        if (j && j.data) j.data.forEach(function (c) { cards.push(ygoSlim_(c)); });
      }
      var have = {}; cards.forEach(function (c) { have[c.id] = 1; }); ids.forEach(function (x) { if (!have[x]) missing.push(String(x)); });
    } else {
      var names = (q.names || []).map(function (n) { return tcgStr_(n, 80); }).filter(Boolean).slice(0, 80), seen = {};
      names = names.filter(function (n) { var k = n.toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; });
      var reqs = names.map(function (n) { return { url: YGO_BASE_ + '?name=' + tcgEnc_(n), headers: TCG_UA_, muteHttpExceptions: true }; });
      var res = reqs.length ? UrlFetchApp.fetchAll(reqs) : [];
      res.forEach(function (r, k) {
        var j2 = null; try { j2 = r.getResponseCode() === 200 ? JSON.parse(r.getContentText()) : null; } catch (e) {}
        if (j2 && j2.data && j2.data[0]) cards.push(ygoSlim_(j2.data[0]));
        else { var f = tcgJson_(YGO_BASE_ + '?fname=' + tcgEnc_(names[k]) + '&num=1&offset=0'); if (f && f.data && f.data[0]) cards.push(ygoSlim_(f.data[0])); else missing.push(names[k]); }
      });
    }
    return { ok: true, cards: cards, missing: missing };
  } catch (e) { return { ok: false, error: tcgStr_(e && e.message || e, 160) }; }
}

// =============================== TCG PRICE LOOKUP (images + prices, optional key) ===============================
function tcgplImageIn_(o, depth) { // first plausible image URL anywhere in the object, preferring larger sizes
  var best = null, rank = function (k, v) { return (/large|high|normal|full/i.test(k + v) ? 3 : /small|thumb|low/i.test(k + v) ? 1 : 2); };
  (function walk(x, d, key) {
    if (!x || d > 4) return;
    if (typeof x === 'string') { if (/^https?:\/\//i.test(x) && (/\.(jpe?g|png|webp)(\?|$)/i.test(x) || /image|img|photo|picture/i.test(key))) { var r = rank(key, x); if (!best || r > best.r) best = { r: r, u: x }; } return; }
    if (typeof x === 'object') Object.keys(x).forEach(function (k) { walk(x[k], d + 1, k); });
  })(o, 0, '');
  return best ? best.u : '';
}
function tcgplPriceIn_(o) { // market price first, then any mid/average/price number
  var found = [];
  (function walk(x, d, key) { if (x == null || d > 5) return; if (typeof x === 'number' || (typeof x === 'string' && /^\d+(\.\d+)?$/.test(x))) { if (/market|mid|avg|average|price|low/i.test(key)) found.push({ k: key, v: Number(x) }); return; } if (typeof x === 'object') Object.keys(x).forEach(function (k) { walk(x[k], d + 1, k); }); })(o, 0, '');
  var pick = found.filter(function (f) { return /market/i.test(f.k) && f.v > 0; })[0] || found.filter(function (f) { return /mid|avg|average/i.test(f.k) && f.v > 0; })[0] || found.filter(function (f) { return f.v > 0; })[0];
  return pick ? pick.v : 0;
}
var TCGPL_GAME_ = { ygo: 'yugioh', pokemon: 'pokemon', op: 'onepiece', mtg: 'mtg' };
/** json: {game:'ygo|pokemon|op', name, setCode?} -> {ok, image, price, name, set} (needs TCGPL_API_KEY) */
function tcgplLookup(json) {
  try {
    var q = JSON.parse(json), game = TCGPL_GAME_[q.game], name = tcgStr_(q.name, 80);
    if (!game || !name) return { ok: false, error: 'Bad request.' };
    var key = PropertiesService.getScriptProperties().getProperty('TCGPL_API_KEY');
    if (!key) return { ok: false, error: 'No TCGPL_API_KEY set.' };
    return tcgCached_('tcgpl:' + game + ':' + name.toLowerCase().slice(0, 90), 86400, function () {
      var j = tcgJson_('https://api.tcgpricelookup.com/v1/cards/search?q=' + tcgEnc_(name) + '&game=' + game + '&limit=8', { 'X-API-Key': key, 'Accept': 'application/json' });
      var list = j && (Array.isArray(j) ? j : (j.data || j.cards || j.results)) || [];
      if (!list.length) return { ok: false, error: 'No match.' };
      var lc = name.toLowerCase(), pick = list.filter(function (c) { return String(c.name || '').toLowerCase() === lc; })[0] || list[0];
      return { ok: true, name: pick.name || name, image: tcgplImageIn_(pick), price: tcgplPriceIn_(pick), set: (pick.set && (pick.set.name || pick.set)) || '' };
    });
  } catch (e) { return { ok: false, error: tcgStr_(e && e.message || e, 160) }; }
}

// =============================== ONE PIECE (optcgapi.com — free, no key) ===============================
var OP_BASE_ = 'https://optcgapi.com/api/';
function opSlim_(c) {
  return { i: c.card_set_id, id: c.card_image_id || c.card_set_id, n: String(c.card_name || ''), s: c.set_id, sn: c.set_name, r: c.rarity, c: c.card_color, t: c.card_type, l: c.life,
    k: c.card_cost == null ? null : Number(c.card_cost), p: c.card_power == null ? null : Number(c.card_power), sub: c.sub_types || '', ct: c.counter_amount, a: c.attribute || '', m: Number(c.market_price) || 0, im: c.card_image || '' };
}
function opPutChunks_(str) { // gzip + base64 + split so a ~1.5 MB index fits CacheService's 100 KB-per-item limit
  var b64 = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(str, 'application/octet-stream')).getBytes()), parts = {}, n = 0;
  for (var i = 0; i < b64.length; i += 90000) parts['op:idx:' + (n++)] = b64.slice(i, i + 90000);
  parts['op:idx:n'] = String(n); CacheService.getScriptCache().putAll(parts, 21600);
}
function opGetChunks_() {
  var c = CacheService.getScriptCache(), n = Number(c.get('op:idx:n')); if (!n) return null;
  var keys = []; for (var i = 0; i < n; i++) keys.push('op:idx:' + i);
  var got = c.getAll(keys), b64 = ''; for (var j = 0; j < n; j++) { if (!got['op:idx:' + j]) return null; b64 += got['op:idx:' + j]; }
  try { return Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(b64), 'application/x-gzip')).getDataAsString(); } catch (e) { return null; }
}
/** -> JSON string of every One Piece card printing (short keys), cached 6h. Returned as {ok, json} */
function opIndex() {
  try {
    var hit = opGetChunks_(); if (hit) return { ok: true, json: hit };
    var all = [], seen = {};
    ['allSetCards/', 'allSTCards/'].forEach(function (p) { var j = tcgJson_(OP_BASE_ + p); if (Array.isArray(j)) j.forEach(function (c) { var k = (c.card_image_id || c.card_set_id) + '|' + c.card_name; if (!seen[k]) { seen[k] = 1; all.push(opSlim_(c)); } }); });
    if (all.length < 100) return { ok: false, error: 'optcgapi.com did not return the card list right now.' };
    var str = JSON.stringify(all); try { opPutChunks_(str); } catch (e) {}
    return { ok: true, json: str };
  } catch (e) { return { ok: false, error: tcgStr_(e && e.message || e, 160) }; }
}
/** card number (e.g. OP01-077) -> {ok, text, printings:[{id, name, image, price}]} */
function opCard(id) {
  try {
    id = String(id || ''); if (!/^[A-Za-z0-9-]{3,14}$/.test(id)) return { ok: false, error: 'Bad card id.' };
    return tcgCached_('op:card:' + id, 43200, function () {
      var j = tcgJson_(OP_BASE_ + 'sets/card/' + tcgEnc_(id) + '/'); if (!Array.isArray(j) || !j.length) return { ok: false, error: 'Card not found.' };
      var base = j.filter(function (c) { return !/\(/.test(String(c.card_name).replace(/\(\d+\)/g, '')); })[0] || j[0];
      return { ok: true, text: tcgStr_(base.card_text, 900), printings: j.map(function (c) { return { id: c.card_image_id, name: c.card_name, image: c.card_image, price: Number(c.market_price) || 0, rarity: c.rarity }; }) };
    });
  } catch (e) { return { ok: false, error: tcgStr_(e && e.message || e, 160) }; }
}

// =============================== LIMITLESS TCG (popular Pokémon decks, read from their public pages) ===============================
var LL_ = 'https://limitlesstcg.com';
function llText_(html) { return String(html || '').replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(); }
/** meta game table: [{r, id, name, icon, count, share}] */
function pkMeta() {
  try {
    return tcgCached_('ll:meta', 21600, function () {
      var r = tcgFetch_(LL_ + '/decks', TCG_HTML_UA_); if (r.code !== 200) return { ok: false, error: 'Limitless did not answer (' + r.code + ').' };
      var out = [], re = /<tr>\s*<td>(\d+)<\/td>\s*<td>((?:\s*<img[^>]*>)+)\s*<\/td>\s*<td>\s*<a href="\/decks\/(\d+)"[^>]*>([\s\S]*?)<\/a>\s*<\/td>\s*<td>\s*([\d,]+)\s*<\/td>\s*<td>\s*([\d.]+)%\s*<\/td>/g, m;
      while ((m = re.exec(r.text)) && out.length < 40) { var im = /src="([^"]+)"/.exec(m[2]); out.push({ r: Number(m[1]), id: m[3], name: llText_(m[4]), icon: im ? im[1] : '', count: Number(String(m[5]).replace(/,/g, '')), share: Number(m[6]) }); }
      return out.length ? { ok: true, decks: out } : { ok: false, error: 'Could not read the Limitless deck table (their page may have changed).' };
    });
  } catch (e) { return { ok: false, error: tcgStr_(e && e.message || e, 160) }; }
}
/** recent top decklists: [{id, t:tournament, cells:[...]}] */
function pkLists() {
  try {
    return tcgCached_('ll:lists', 21600, function () {
      var r = tcgFetch_(LL_ + '/decks/lists', TCG_HTML_UA_); if (r.code !== 200) return { ok: false, error: 'Limitless did not answer (' + r.code + ').' };
      var rows = r.text.split(/<tr/i).slice(1), out = [], cur = '', seen = {};
      rows.forEach(function (row) {
        var h = /<th[^>]*sub-heading[^>]*>([\s\S]*?)<\/th>/i.exec(row); if (h) { cur = llText_(h[1]); return; }
        var m = /href="\/decks\/list\/(\d+)"/.exec(row); if (!m || seen[m[1]] || out.length >= 40) return; seen[m[1]] = 1;
        var cells = []; row.replace(/<td[^>]*>([\s\S]*?)<\/td>/gi, function (_, c) { var t = llText_(c); if (t) cells.push(t.slice(0, 60)); return ''; });
        out.push({ id: m[1], t: cur, cells: cells.slice(0, 5) });
      });
      return out.length ? { ok: true, lists: out } : { ok: false, error: 'Could not read the Limitless decklists page.' };
    });
  } catch (e) { return { ok: false, error: tcgStr_(e && e.message || e, 160) }; }
}
/** one decklist -> {ok, title, lines:[{qty,name,code,num}]} (several parsing strategies; the page layout is unverified) */
function pkList(id) {
  try {
    id = String(id || ''); if (!/^\d{1,9}$/.test(id)) return { ok: false, error: 'Bad deck id.' };
    return tcgCached_('ll:list:' + id, 43200, function () {
      var r = tcgFetch_(LL_ + '/decks/list/' + id, TCG_HTML_UA_); if (r.code !== 200) return { ok: false, error: 'Limitless did not answer (' + r.code + ').' };
      var lines = pkParse_(r.text), total = lines.reduce(function (s, l) { return s + l.qty; }, 0), t = /<title>([\s\S]*?)<\/title>/i.exec(r.text);
      if (total < 40) return { ok: false, error: 'Could not read the card list from that Limitless page (found ' + total + ' cards). Run probeLimitlessList() and send me the log.' };
      return { ok: true, title: llText_(t ? t[1] : '').replace(/\s*[–-]\s*Limitless.*$/i, ''), lines: lines };
    });
  } catch (e) { return { ok: false, error: tcgStr_(e && e.message || e, 160) }; }
}
function pkTotal_(l) { return l.reduce(function (s, x) { return s + x.qty; }, 0); }
function pkParse_(html) {
  var out = [], m, re;
  // 1) elements carrying the set code and number as attributes (count + name inside the element)
  re = /<[^>]*data-set="([A-Za-z0-9-]+)"[^>]*data-number="([A-Za-z0-9]+)"[^>]*>([\s\S]{0,240}?)(?=<(?:div|li|tr)\b|$)/g;
  while ((m = re.exec(html))) { var t = llText_(m[3]), q = /^(\d{1,2})\s*x?\s+(.+)$/.exec(t); if (q) out.push({ qty: Number(q[1]), name: q[2].trim(), code: m[1].toUpperCase(), num: m[2] }); }
  if (pkTotal_(out) >= 30) return out;
  // 2) a card link /cards/SET/NUMBER, with the count before it and the name either inside or just before the link
  out = []; re = /(\d{1,2})\s*x?\s*<a[^>]*href="\/cards\/([A-Za-z0-9-]+)\/([A-Za-z0-9]+)"[^>]*>([\s\S]{1,80}?)<\/a>/g;
  while ((m = re.exec(html))) out.push({ qty: Number(m[1]), name: llText_(m[4]), code: m[2].toUpperCase(), num: m[3] });
  if (pkTotal_(out) < 30) { out = []; re = /(\d{1,2})\s*(?:<[^>]+>\s*)*([^<>\n]{2,60}?)\s*(?:<[^>]+>\s*)*<a[^>]*href="\/cards\/([A-Za-z0-9-]+)\/([A-Za-z0-9]+)"/g; while ((m = re.exec(html))) out.push({ qty: Number(m[1]), name: llText_(m[2]), code: m[3].toUpperCase(), num: m[4] }); }
  if (pkTotal_(out) >= 30) return out;
  // 3) plain text lines in PTCG Live format: "4 Dragapult ex TWM 130"
  out = []; var txt = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, '').replace(/<\/(?:div|li|p|tr|h\d)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#039;|&#39;/g, "'");
  txt.split('\n').forEach(function (ln) { var x = /^\s*(\d{1,2})\s+(.+?)\s+([A-Z]{2,5}(?:-[A-Z]+)?)\s+(\d{1,3}[a-zA-Z]?)\s*$/.exec(ln.replace(/\s+/g, ' ')); if (x) out.push({ qty: Number(x[1]), name: x[2].trim(), code: x[3], num: x[4] }); });
  return out;
}

// =============================== owner-only diagnostics ===============================
/** Run from the editor if popular Pokémon decks fail to load: prints what a Limitless decklist page really looks like. */
function probeLimitlessList() {
  assertOwner_();
  var l = pkLists(); Logger.log('lists: ' + JSON.stringify(l).slice(0, 600));
  var id = l && l.ok && l.lists[0] ? l.lists[0].id : '30165', r = tcgFetch_(LL_ + '/decks/list/' + id, TCG_HTML_UA_);
  Logger.log('--- /decks/list/' + id + ' -> HTTP ' + r.code + ' (' + r.text.length + ' chars)');
  var body = r.text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ''), i = body.search(/decklist|<h1/i);
  Logger.log('around the decklist: ' + body.slice(Math.max(0, i), Math.max(0, i) + 3500).replace(/\s+/g, ' '));
  Logger.log('parsed lines: ' + JSON.stringify(pkParse_(r.text).slice(0, 8)));
}
/** Run once after adding TCGPL_API_KEY to confirm images/prices come back. */
function probeTcgpl() {
  assertOwner_();
  [['ygo', 'Dark Magician'], ['pokemon', 'Charizard ex'], ['op', 'Monkey D. Luffy']].forEach(function (g) { Logger.log(g[0] + ' / ' + g[1] + ' -> ' + JSON.stringify(tcgplLookup(JSON.stringify({ game: g[0], name: g[1] })))); });
}
