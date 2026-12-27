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

  function frei(paper, stand, jetzt) {
    const da = new Set([...((stand && stand.offen) || []), ...((stand && stand.fertig) || [])].map(p => p.key || key(p))), gesehen = new Set();
    return ((paper && paper.offen) || []).filter(o => { const k = key(o); if (!NAMEN[o.coin] || da.has(k) || gesehen.has(k) || !(jetzt >= o.einstieg_t && jetzt - o.einstieg_t <= FRIST)) return false; gesehen.add(k); return true; });
  }

  function html(x, paper, jetzt) {
    const p = x.pruefung, s = x.stand, dis = x.laedt ? ' disabled' : '';
    const kopf = '<div class="kf-t"><h2>Mit echtem Geld kaufen</h2></div>', fehler = x.fehler ? `<p class="kf-s dn" role="alert">${esc(x.fehler)}</p>` : '';
    const token = x.neuesToken ? `<p class="kf-s"><b>Dein Code, nur jetzt sichtbar.</b> Trag ihn bei Cloudflare als HANDEL&#95;TOKEN ein. Schick ihn niemandem, auch nicht in den Chat.<br><code class="th-c">${esc(x.neuesToken)}</code></p><p class="kf-l">${knopf('kopie', 'Code kopieren')}</p>` : '';
    if (!x.url || !x.token || !p) return `<section class="kf">${kopf}
      <p class="kf-s">Du tippst auf Ja, die App kauft bei Kraken, setzt den Stop und verkauft selbst. Der Teil ist fertig gebaut, aber noch nicht mit deinem Konto verbunden.</p>
      ${x.url && x.token ? `<p class="kf-s">${x.laedt ? 'Verbindung wird geprüft …' : 'Noch keine Verbindung.'}</p>` : ''}
      <details class="mehr"${x.neuesToken ? ' open' : ''}><summary>Verbinden</summary><ol class="kf-o">
      <li>Bei Kraken anmelden und Futures freischalten. Dafür gibt es dort einen kurzen Fragebogen.</li>
      <li>Geld vom normalen Konto ins Futures-Konto schieben. Nur so viel, wie du ganz verlieren kannst.</li>
      <li>Einen Futures-Schlüssel erstellen: <b>General API: Full Access</b>, <b>Withdrawal API: No Access</b>.</li>
      <li>Hier einen Code erzeugen und kopieren.</li>
      <li><a href="${ANLEGEN}" target="_blank" rel="noopener">Bei Cloudflare anlegen</a> und dort Code und Schlüssel eintragen.</li>
      <li>Die Adresse von Cloudflare hier eintragen.</li></ol>
      <p class="kf-l">${knopf('token', x.token ? 'Neuen Code erzeugen' : 'Code erzeugen')}${knopf('url', x.url ? 'Adresse ändern' : 'Adresse eintragen')}${knopf('uebernehmen', 'Von anderem Gerät übernehmen')}${x.url && x.token ? knopf('stand', 'Noch einmal prüfen', dis) : ''}</p></details>${token}${fehler}</section>`;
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
      ${p.schalter === 'TEST' && kann ? '<p class="kf-s">Freigeschaltet ist nur der Technik-Test. Signale mit echtem Geld sind noch gesperrt.</p>' : ''}${fehler}
      <p class="kf-l">${knopf('stand', x.laedt ? 'Prüft …' : 'Neu prüfen', dis)}${s && s.notaus ? knopf('aus', 'Not-Aus aufheben', dis) : knopf('notaus', 'Not-Aus', ` class="th-n"${dis}`)}${klaer ? knopf('geklaert', 'Bei Kraken nachgesehen', dis) : ''}</p>
      <details class="mehr"><summary>Verbindung</summary><p class="kf-s">${esc(x.url)}</p><p class="kf-l">${knopf('geraet', 'Für ein weiteres Gerät kopieren')}${knopf('url', 'Adresse ändern')}${knopf('token', 'Neuen Code erzeugen')}</p></details>${token}</section>`;
  }
  return { html, frei, key };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Echthandel;
