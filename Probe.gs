/**
 * AntiDeck data-source probe. Add as a NEW file in Apps Script, e.g. "Probe.gs".
 * Run probeSources() ONCE from the editor (select it in the function dropdown -> Run), then open
 * View -> Logs (or "Execution log") and copy everything it printed. It only reads small samples.
 *
 * Before running: Project Settings -> Script Properties -> add  TCGPL_API_KEY  = your free key from
 * tcgpricelookup.com (the probe still runs without it, but the TCG Price Lookup section is skipped).
 */

function probeSources() {
  assertOwner_(); // owner only (defined in Privacy.gs)
  var out = [];
  var say = function (s) { out.push(s); Logger.log(s); };
  var get = function (url, headers) {
    try {
      var r = UrlFetchApp.fetch(url, { headers: headers || { 'User-Agent': 'AntiDeck/0.19 (Google Apps Script)', 'Accept': 'application/json' }, muteHttpExceptions: true, followRedirects: true });
      return { code: r.getResponseCode(), text: r.getContentText(), headers: r.getHeaders() };
    } catch (e) { return { code: 0, text: 'ERROR ' + String(e.message || e), headers: {} }; }
  };
  var snip = function (t, n) { return String(t).replace(/\s+/g, ' ').slice(0, n || 1500); };

  say('=== 1. TCG Price Lookup (images + prices; needs TCGPL_API_KEY) ===');
  var key = PropertiesService.getScriptProperties().getProperty('TCGPL_API_KEY');
  if (!key) say('SKIPPED: no TCGPL_API_KEY Script Property.');
  else {
    [['yugioh', 'Dark Magician'], ['pokemon', 'Charizard ex'], ['onepiece', 'Monkey D. Luffy']].forEach(function (g) {
      var r = get('https://api.tcgpricelookup.com/v1/cards/search?q=' + encodeURIComponent(g[1]) + '&game=' + g[0] + '&limit=2', { 'X-API-Key': key, 'Accept': 'application/json' });
      say('--- game=' + g[0] + ' q=' + g[1] + ' -> HTTP ' + r.code);
      say(snip(r.text, 2200));
      var h = r.headers || {}; Object.keys(h).forEach(function (k) { if (/ratelimit|quota|remaining|limit/i.test(k)) say('header ' + k + ': ' + h[k]); });
    });
    var s = get('https://api.tcgpricelookup.com/v1/games', { 'X-API-Key': key, 'Accept': 'application/json' }); say('--- /v1/games -> HTTP ' + s.code); say(snip(s.text, 900));
  }

  say('\n=== 2. YGOPRODeck (Yu-Gi-Oh! card data + banlist; data only, no images) ===');
  var y1 = get('https://db.ygoprodeck.com/api/v7/cardinfo.php?name=Dark%20Magician'); say('--- name=Dark Magician -> HTTP ' + y1.code); say(snip(y1.text, 1800));
  var y2 = get('https://db.ygoprodeck.com/api/v7/cardinfo.php?banlist=tcg&num=3&offset=0'); say('--- banlist=tcg (first 3) -> HTTP ' + y2.code); say(snip(y2.text, 1500));

  say('\n=== 3. optcgapi.com (One Piece) — trying the likely endpoints ===');
  ['https://optcgapi.com/api/sets/', 'https://optcgapi.com/api/allSetCards/', 'https://optcgapi.com/api/allSTCards/', 'https://optcgapi.com/api/sets/card/OP01-001/', 'https://optcgapi.com/api/decks/', 'https://optcgapi.com/api/allDecks/'].forEach(function (u) {
    var r = get(u); say('--- ' + u + ' -> HTTP ' + r.code + ' (' + String(r.text).length + ' chars)'); say(snip(r.text, 900));
  });

  say('\n=== 4. Limitless TCG (popular Pokémon decks) — page structure ===');
  ['https://limitlesstcg.com/decks', 'https://limitlesstcg.com/decks/lists'].forEach(function (u) {
    var r = get(u, { 'User-Agent': 'Mozilla/5.0 (compatible; AntiDeck/0.19)', 'Accept': 'text/html' });
    var t = String(r.text);
    say('--- ' + u + ' -> HTTP ' + r.code + ' (' + t.length + ' chars)');
    var links = (t.match(/href="\/decks\/[^"]+"/g) || []).slice(0, 12); say('deck links: ' + links.join(' | '));
    var rows = t.match(/<tr[\s\S]*?<\/tr>/g) || []; say('table rows found: ' + rows.length); if (rows[1]) say('sample row: ' + snip(rows[1], 900));
    say('start of page: ' + snip(t.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, ''), 700));
  });

  say('\n=== DONE. Copy everything above and paste it back. ===');
  return out.join('\n');
}
