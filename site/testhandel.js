/* Testnetz-Bedienung (25.12.2026): Anzeige fuer den Test-Worker (worker/src/handel-index.js).

   Reine Funktion: Zustand rein, HTML raus. Es geht nur um Testboersen und den Kraken-Trockenlauf; der
   Worker kennt keine Live-Adresse. Die App schickt nur, WELCHES Signal gemeint ist. */
const Testhandel = (() => {
  const NAMEN = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' }, FRIST = 30 * 60000;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const z = (v, d) => v == null || !isFinite(v) ? '—' : Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  const usd = v => z(v, Math.abs(v) >= 10000 ? 0 : 2) + ' $';
  const GRUND = { stop: 'Stop', engine: 'Engine hat beendet', zeit: '4 Tage um', notaus: 'Not-Aus', 'stop fehlte': 'Stop fehlte' };
  const SAUBER = new Set(['stop', 'engine', 'zeit']);
  const key = o => `${o.coin}:${o.einstieg_t}:${o.seite}`;
  const wort = o => `${NAMEN[o.coin] || esc(o.coin)} ${o.seite === 1 ? 'Long' : 'Short'}`;

  /* Zaehlt fuer das Startkriterium: nur regulaer beendete Trades. */
  const sauber = stand => ((stand && stand.fertig) || []).filter(t => !t.probe && !t.nk && SAUBER.has(t.grund) && t.zuKurs > 0).length;
  const proben = stand => ((stand && stand.fertig) || []).filter(t => t.probe && SAUBER.has(t.grund) && t.zuKurs > 0).length;

  /* Der Worker nimmt Freigaben nur 30 Minuten an. Hier dieselbe Frist, damit kein Knopf
     erscheint, der sicher abgelehnt wird. Massgeblich bleibt die Pruefung im Worker. */
  function frei(paper, stand, jetzt) {
    const da = new Set([...((stand && stand.offen) || []), ...((stand && stand.fertig) || [])].map(p => p.key || key(p)));
    return ((paper && paper.offen) || []).filter(o => jetzt >= o.einstieg_t && jetzt - o.einstieg_t <= FRIST && !da.has(key(o)));
  }

  const knopf = (was, text, mehr) => `<button type="button" data-th="${was}"${mehr || ''}>${text}</button>`;

  /* Position ohne Gegenstueck in den Signaldaten: Der Stop wird dann nicht mehr nachgezogen. */
  function ohneSignal(p, paper, jetzt) {
    if (p.probe || p.status !== 'offen' || !paper || !paper.geladen || jetzt - p.einstieg_t < 90 * 60000) return false;
    return ![...(paper.offen || []), ...(paper.trades || [])].some(o => key(o) === (p.basisKey || p.key || key(p)));
  }

  function html(x, paper, jetzt) {
    const s = x.stand, bereit = x.url && x.token, laeuft = s && s.ok, trocken = !laeuft || s.modus === 'kraken-trocken';
    const kopf = `<div class="kf-t"><span class="kf-test">Test</span> <h2>${trocken ? 'Probelauf mit Kraken-Kursen' : 'Üben an der Testbörse'}</h2></div>`;
    const token = x.neuesToken ? `<p class="kf-s"><b>Neues Token. Trage es jetzt in Cloudflare als Secret HANDEL&#95;TOKEN ein:</b><br><code class="th-c">${esc(x.neuesToken)}</code><br>Es wird nur einmal angezeigt. Nicht in Chats kopieren.</p>` : '';
    const fehler = x.fehler ? `<p class="kf-s dn">${esc(x.fehler)}</p>` : '';
    const einrichten = `<p class="kf-l">${knopf('url', x.url ? 'Adresse ändern' : 'Worker-Adresse eintragen')}${knopf('token', x.token ? 'Neues Token' : 'Token erzeugen')}</p>`;
    if (!bereit) return `<section class="kf">${kopf}
      <p class="kf-s">Hier läuft der ganze Trade mit echten Kraken-Kursen durch: Kauf, Stop, Verkauf. Es wird aber nie eine Order gesendet.</p>
      <p class="kf-l">${knopf('uebernehmen', 'Schon auf einem anderen Gerät eingerichtet')}</p>
      <details class="mehr"><summary>Neu einrichten</summary><ol class="kf-o"><li>„Token erzeugen“ antippen und den Code kopieren.</li>
      <li><a href="https://deploy.workers.cloudflare.com/?url=https://github.com/ozancanerd-ship-it/cl/tree/main/worker/einrichten/kraken-trocken" target="_blank" rel="noopener">Bei Cloudflare anlegen</a> und den Code eintragen. Ein Kraken-Schlüssel ist nicht nötig.</li>
      <li>Die Adresse, die auf „workers.dev“ endet, hier eintragen.</li></ol>${einrichten}</details>${token}${fehler}</section>`;
    const an = laeuft ? frei(paper, s, jetzt) : [];
    const gesperrt = laeuft && (s.notaus || s.abweichung), offen = laeuft ? s.offen : [], klaer = offen.filter(p => p.status === 'beginnt' || p.status === 'gefahr');
    return `<section class="kf">${kopf}
      ${!laeuft ? `<p class="kf-s">${x.laedt ? 'Lädt …' : 'Noch kein Stand geladen.'}</p>` : `
      ${s.notaus ? '<p class="kf-s dn"><b>Not-Aus ist an.</b> Neue Trades sind gesperrt, offene werden innerhalb einer Minute geschlossen.</p>' : ''}
      ${s.abweichung ? `<p class="kf-s dn"><b>Gesperrt, bis das geklärt ist:</b> ${esc((s.grund || []).join('; ')) || 'Bestand und Börse stimmen nicht überein'}</p>` : ''}
      ${an.map(o => `<div class="kf-c ue-s"><div class="kf-k"><b>${wort(o)}</b><span class="mono kf-kurs">${usd(o.einstieg)}</span></div>
        <p class="kf-s">Stop ${usd(o.stop)}. Der Worker prüft Kurs, Verlustgrenzen und Größe noch einmal selbst.</p>
        ${gesperrt ? '' : `${s.modus === 'kraken-trocken' ? `<p class="kf-l"><button type="button" data-th="nachkauf" aria-pressed="${!!x.nachkauf}">${x.nachkauf ? '✓ Nachkauf erlaubt' : 'Nachkauf erlauben'}</button></p>
        <p class="kf-s">${x.nachkauf ? 'Dein Ja gilt dann auch für einen zweiten Kauf: Liegt der Trade so weit im Plus, wie er am Stop verlieren würde, kauft die App dieselbe Menge noch einmal. Dreht der Kurs danach, verlierst du bis etwa 1,4-mal so viel wie ohne Nachkauf.' : 'Ohne Nachkauf bleibt es bei diesem einen Kauf.'}</p>` : ''}
        <p class="kf-l">${[['0.5', 'Ja, normal, 0,5 % Risiko'], ['1', 'Ja, mutig, 1 % Risiko']].map(([r, t]) => knopf('frei', t, ` data-key="${esc(key(o))}" data-risiko="${r}"${x.laedt ? ' disabled' : ''}`)).join('')}</p>`}</div>`).join('')}
      ${offen.length ? `<table class="kalk"><tr><th>Offen</th><td class="kopf">Einstieg</td><td class="kopf">Stop</td></tr>${offen.map(p => `<tr><th>${wort(p)}${p.probe ? '<br><small>Probe</small>' : p.nk ? '<br><small>Nachkauf</small>' : p.nachkauf === 'erlaubt' ? '<br><small>Nachkauf erlaubt</small>' : ''}${p.status !== 'offen' ? '<br><small class="dn">ungeklärt</small>' : ohneSignal(p, paper, jetzt) ? '<br><small class="dn">Signal weg</small>' : ''}</th><td>${usd(p.einstieg)}</td><td>${usd(p.stop)}</td></tr>`).join('')}</table>`
        : an.length ? '' : '<p class="kf-s">Keine offene Position und kein frisches Signal. Ausführen geht nur in den ersten 30 Minuten nach einem Signal.</p>'}
      ${s.fertig.length ? `<table class="kalk"><tr><th>Beendet</th><td class="kopf">Grund</td><td class="kopf">Ergebnis</td></tr>${s.fertig.slice().sort((a, b) => b.zuT - a.zuT).slice(0, 10).map(t => `<tr><th>${wort(t)}${t.probe ? '<br><small>Probe</small>' : t.nk ? '<br><small>Nachkauf</small>' : ''}</th><td>${esc(t.probe && t.grund === 'engine' ? 'planmäßig' : GRUND[t.grund] || t.grund)}</td><td class="${t.usd > 0 ? 'up' : 'dn'}">${t.usd > 0 ? '+' : ''}${usd(t.usd)}</td></tr>`).join('')}</table>` : ''}
      ${offen.some(p => ohneSignal(p, paper, jetzt)) ? '<p class="kf-s dn">Zu einer Position gibt es kein laufendes Signal mehr. Ihr Stop bleibt liegen, wird aber nicht nachgezogen. Verkauft wird am Stop oder spätestens 4 Tage nach dem Einstieg.</p>' : ''}
      <p class="kf-s">${sauber(s)} von 10 Test-Trades nach echtem Signal sauber beendet.${trocken ? ' Ob Kraken echte Orders deines Kontos annimmt, zeigt der Probelauf nicht.' : ''}</p>
      ${gesperrt || offen.length ? '' : `<div class="kf-c ue-s"><b>Ablauf jetzt ausprobieren</b>
        <p class="kf-s">${trocken ? 'Ein kleiner Trade auf dem Papier' : 'Ein kleiner Trade mit Spielgeld'}: Kauf, Stop setzen, Stop nachziehen, nach etwa 5 Minuten Verkauf. Er prüft nur die Technik, nicht die Strategie.${proben(s) ? ` Bisher ${proben(s)} sauber durchgelaufen.` : ''}</p>
        <p class="kf-l">${['BTC', 'ETH', 'SOL'].map(c => knopf('probe', NAMEN[c], ` data-coin="${c}"${x.laedt ? ' disabled' : ''}`)).join('')}</p></div>`}`}
      ${fehler}
      <p class="kf-l">${knopf('stand', 'Stand laden', x.laedt ? ' disabled' : '')}${laeuft && s.notaus ? knopf('aus', 'Not-Aus aufheben') : knopf('notaus', 'Not-Aus', ' class="th-n"')}${klaer.length || (laeuft && s.abweichung && !offen.length) ? knopf('geklaert', 'An der Börse geprüft, Sperre lösen') : ''}</p>
      <details class="mehr"><summary>Verbindung</summary><p class="kf-s">${esc(x.url)}</p><p class="kf-l">${knopf('geraet', 'Für ein weiteres Gerät kopieren')}</p>${einrichten}</details>${token}
      <p class="kf-f">${trocken ? 'Kein echtes Geld. Dieser Teil liest nur öffentliche Kurse und hat keinen Zugang zu deinem Kraken-Konto.' : 'Nur Testgeld. Dieser Worker kennt keine Adresse, über die echte Orders laufen könnten.'}</p></section>`;
  }
  return { html, frei, sauber, proben, key, FRIST };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = Testhandel;
