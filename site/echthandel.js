/* Echtgeld bei Kraken-Futures (28.12.2026): Anzeige fuer worker/src/echt.js.

   Reine Funktion: Zustand rein, HTML raus. Knoepfe zum Kaufen erscheinen nur, wenn der Worker selbst
   meldet, dass sein Schalter an ist und alle Pruefungen stehen. Er prueft vor jeder Order noch einmal. */
const Echthandel = (() => {
  const NAMEN = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' }, FRIST = 30 * 60000;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const z = (v, d) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const usd = v => z(v, Math.abs(v) >= 10000 ? 0 : 2) + ' $';
  const GRUND = { stop: 'Stop', engine: 'Signal beendet', zeit: '4 Tage um', notaus: 'Not-Aus', 'stop fehlte': 'Stop fehlte' };
  const key = o => `${o.coin}:${o.einstieg_t}:${o.seite}`;
  const wort = o => `${NAMEN[o.coin] || esc(o.coin)} ${o.seite === 1 ? 'Long' : 'Short'}`;
  const knopf = (was, text, mehr) => `<button type="button" data-eh="${was}"${mehr || ''}>${text}</button>`;
  const ANLEGEN = 'https://deploy.workers.cloudflare.com/?url=https://github.com/ozancanerd-ship-it/cl/tree/main/worker/einrichten/kraken-echt';

  /* Ein Schritt je Bildschirm. Der private Schluessel ist bei Kraken nur einmal sichtbar, deshalb steht
     das Cloudflare-Formular schon offen, bevor er erstellt wird. */
  const SCHRITTE = [
    { t: 'Futures bei Kraken freischalten', h: ['Öffne die App Kraken Pro und such oben nach „ETH Perp“.', 'Kannst du dort Long antippen, ist alles frei. Sonst führt Kraken dich durch einen kurzen Fragebogen und fragt nach deiner Steuer-ID.'], url: 'https://pro.kraken.com/app/trade/futures-eth-usd-perp', link: 'Kraken Pro öffnen' },
    { t: 'Geld ins Futures-Konto schieben', h: ['In Kraken Pro: Portfolio, dann „Transfer“, von Spot zu Derivatives.', 'Für den Test reichen 20 €. Schieb nur so viel, wie du ganz verlieren kannst.'] },
    { t: 'Code für die App erzeugen', h: ['Damit dürfen nur deine Geräte kaufen. Kopier ihn, gleich brauchst du ihn.'] },
    { t: 'Bei Cloudflare anlegen', h: ['Melde dich an und füg den Code bei HANDEL&#95;TOKEN ein. ECHTGELD bleibt auf NEIN.', 'Lass die Seite offen. Die zwei Felder für Kraken füllst du im nächsten Schritt.'], url: ANLEGEN, link: 'Cloudflare öffnen' },
    { t: 'Schlüssel bei Kraken erstellen', h: ['Öffne Kraken Pro im Browser: dein Name oben rechts, Settings, API, Schlüssel für Derivatives.', '<b>General API: Full Access</b><br><b>Withdrawal API: No Access</b>', 'Kopier den Public Key zu KRAKEN&#95;FUTURES&#95;KEY und den Private Key zu KRAKEN&#95;FUTURES&#95;SECRET. Der private ist nur einmal sichtbar. Schick beide niemandem, auch nicht in den Chat.', 'Danach bei Cloudflare auf „Deploy“ tippen.'], url: 'https://pro.kraken.com/', link: 'Kraken im Browser öffnen' },
    { t: 'Adresse eintragen', h: ['Cloudflare zeigt am Ende eine Adresse, die auf „workers.dev“ endet. Kopier sie und trag sie hier ein.', 'Die App prüft dann alles. Gekauft wird dabei nichts.'] },
  ];

  function frei(paper, stand, jetzt) {
    const da = new Set([...((stand && stand.offen) || []), ...((stand && stand.fertig) || [])].map(p => p.key || key(p))), gesehen = new Set();
    return ((paper && paper.offen) || []).filter(o => { const k = key(o); if (!NAMEN[o.coin] || da.has(k) || gesehen.has(k) || !(jetzt >= o.einstieg_t && jetzt - o.einstieg_t <= FRIST)) return false; gesehen.add(k); return true; });
  }

  function html(x, paper, jetzt) {
    const p = x.pruefung, s = x.stand, dis = x.laedt ? ' disabled' : '';
    const kopf = '<div class="kf-t"><h2>Mit echtem Geld kaufen</h2></div>', fehler = x.fehler ? `<p class="kf-s dn" role="alert">${esc(x.fehler)}</p>` : '';
    const token = x.neuesToken ? `<p class="kf-s"><b>Dein Code, nur jetzt sichtbar.</b> Trag ihn bei Cloudflare als HANDEL&#95;TOKEN ein. Schick ihn niemandem, auch nicht in den Chat.<br><code class="th-c">${esc(x.neuesToken)}</code></p><p class="kf-l">${knopf('kopie', 'Code kopieren')}</p>` : '';
    if (!x.url || !x.token || !p) {
      const n = Math.min(Math.max(Number(x.schritt) || 1, 1), SCHRITTE.length), q = SCHRITTE[n - 1];
      return `<section class="kf">${kopf}
      <p class="kf-s">Du tippst auf Ja, die App kauft bei Kraken, setzt den Stop und verkauft selbst. Dein Konto ist dafür noch nicht verbunden. Das geht komplett am iPhone.</p>
      <div class="kf-c ue-s"><small>Schritt ${n} von ${SCHRITTE.length}</small><b>${q.t}</b>${q.h.map(t => `<p class="kf-s">${t}</p>`).join('')}
        ${q.url ? `<p class="kf-l"><a class="eh-a" href="${q.url}" target="_blank" rel="noopener">${q.link}</a></p>` : ''}
        ${n === 3 ? `${token}<p class="kf-l">${knopf('token', x.token ? 'Neuen Code erzeugen' : 'Code erzeugen')}</p>` : ''}
        ${n === SCHRITTE.length ? `<p class="kf-l">${knopf('url', x.url ? 'Adresse ändern' : 'Adresse eintragen')}${x.url && x.token ? knopf('stand', x.laedt ? 'Prüft …' : 'Noch einmal prüfen', dis) : ''}</p>` : ''}
        <p class="kf-l">${n > 1 ? knopf('zurueck', 'Zurück') : ''}${n < SCHRITTE.length ? knopf('weiter', 'Erledigt, weiter', ` class="eh-w"${n === 3 && !x.token ? ' disabled' : ''}`) : ''}</p></div>${fehler}
      <p class="kf-l">${knopf('uebernehmen', 'Schon auf einem anderen Gerät verbunden')}</p></section>`;
    }
    const offen = (s && s.offen) || [], fertig = (s && s.fertig) || [], gesperrt = !s || s.notaus || s.abweichung, kann = p.bereit && !gesperrt;
    const an = p.schalter === 'JA' && kann ? frei(paper, s, jetzt) : [], klaer = offen.some(q => q.status === 'beginnt' || q.status === 'gefahr') || (s && s.abweichung && !offen.length);
    return `<section class="kf">${kopf}
      ${s && s.notaus ? '<p class="kf-s dn"><b>Not-Aus ist an.</b> Neue Käufe sind gesperrt, offene Positionen werden innerhalb einer Minute geschlossen.</p>' : ''}
      ${s && s.abweichung ? `<p class="kf-s dn"><b>Gesperrt, bis das geklärt ist:</b> ${esc((s.grund || []).join('; ')) || 'Bestand und Börse stimmen nicht überein'}</p>` : ''}
      <div class="eh-p">${p.schritte.map(q => `<p class="${q.ok ? 'an' : ''}"><i aria-hidden="true">${q.ok ? '✓' : ''}</i><b>${esc(q.was)}</b><span>${esc(q.text)}</span></p>`).join('')}</div>
      ${an.map(o => `<div class="kf-c ue-s"><div class="kf-k"><b>${wort(o)}</b><span class="mono kf-kurs">${usd(o.einstieg)}</span></div><p class="kf-s">Stop ${usd(o.stop)}. Höchstens ${z(p.maxUsd, 0)} $ Einsatz, am Stop verlierst du etwa 0,5 % deines Futures-Kontos.</p>
        ${x.reif ? '' : '<p class="kf-s dn">Die Teststrategie hat deine eigenen Startpunkte noch nicht erfüllt. Ein Gewinn ist nicht belegt.</p>'}
        <p class="kf-l">${knopf('frei', 'Ja, mit echtem Geld', ` data-key="${esc(key(o))}" data-text="${esc(`${wort(o)} bei ${usd(o.einstieg)}, Stop ${usd(o.stop)}, höchstens ${z(p.maxUsd, 0)} $ Einsatz.`)}"${dis}`)}</p></div>`).join('')}
      ${offen.length ? `<table class="kalk"><tr><th>Offen</th><td class="kopf">Einstieg</td><td class="kopf">Stop</td></tr>${offen.map(q => `<tr><th>${wort(q)}${q.probe ? '<br><small>Technik-Test</small>' : ''}${q.status !== 'offen' ? '<br><small class="dn">ungeklärt</small>' : ''}</th><td>${usd(q.einstieg)}</td><td>${usd(q.stop)}</td></tr>`).join('')}</table>` : ''}
      ${fertig.length ? `<table class="kalk"><tr><th>Beendet</th><td class="kopf">Grund</td><td class="kopf">Ergebnis</td></tr>${fertig.slice().sort((a, b) => b.zuT - a.zuT).slice(0, 10).map(t => `<tr><th>${wort(t)}${t.probe ? '<br><small>Technik-Test</small>' : ''}</th><td>${esc(GRUND[t.grund] || t.grund)}</td><td class="${t.usd >= 0 ? 'up' : 'dn'}">${t.usd >= 0 ? '+' : '−'}${z(Math.abs(t.usd), 2)} $</td></tr>`).join('')}</table>` : ''}
      ${kann && !offen.length ? `<div class="kf-c ue-s"><b>Technik-Test mit echtem Geld</b><p class="kf-s">Kauft für höchstens 8 $, setzt den Stop und verkauft nach etwa 5 Minuten. Er zeigt nur, ob dein Konto die Orders annimmt. Mit einem Gewinn hat er nichts zu tun, er kostet wahrscheinlich ein paar Cent.</p>
        <p class="kf-l">${['ETH', 'SOL'].map(c => knopf('probe', NAMEN[c], ` data-coin="${c}" data-name="${NAMEN[c]}"${dis}`)).join('')}</p></div>` : ''}
      ${p.schalter === 'NEIN' ? `<div class="kf-c ue-s"><b>Kaufen freischalten</b><p class="kf-s">Das kannst nur du: bei Cloudflare den Worker „trading-kraken-echt“ öffnen, dann Settings, Variables, und ECHTGELD auf <b>TEST</b> stellen. Damit geht nur der Technik-Test bis 8 $. Signale mit echtem Geld brauchen <b>JA</b>.</p><p class="kf-l"><a class="eh-a" href="https://dash.cloudflare.com/?to=/:account/workers-and-pages" target="_blank" rel="noopener">Cloudflare öffnen</a></p></div>` : ''}
      ${p.schalter === 'TEST' && kann ? '<p class="kf-s">Freigeschaltet ist nur der Technik-Test. Signale mit echtem Geld sind noch gesperrt.</p>' : ''}${fehler}
      <p class="kf-l">${knopf('stand', x.laedt ? 'Prüft …' : 'Neu prüfen', dis)}${s && s.notaus ? knopf('aus', 'Not-Aus aufheben', dis) : knopf('notaus', 'Not-Aus', ` class="th-n"${dis}`)}${klaer ? knopf('geklaert', 'Bei Kraken nachgesehen', dis) : ''}</p>
      <details class="mehr"><summary>Verbindung</summary><p class="kf-s">${esc(x.url)}</p><p class="kf-l">${knopf('geraet', 'Für ein weiteres Gerät kopieren')}${knopf('url', 'Adresse ändern')}${knopf('token', 'Neuen Code erzeugen')}</p></details>${token}</section>`;
  }
  return { html, frei, key };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Echthandel;
