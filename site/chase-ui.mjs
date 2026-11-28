import {
  CHASE_HOURS, PILOT, ROAD_STATUS, directionsUrl, inPilot, loadChase, planChase
} from './chase.mjs';

const H = 3600e3;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);
const percent = value => value == null ? '—' : `${Math.round(value * 100)}%`;
const external = (label, url, cls = '') => `<a class="${cls}" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
const clock = new Intl.DateTimeFormat('en-GB', { timeZone: PILOT.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const time = stamp => clock.format(stamp);
const range = (a, b) => `${time(a)}–${time(b)}`;
const name = row => row.spot?.name || 'Stay here';

function ruleOut(row) {
  switch (row.reason) {
    case 'already-here': return 'This spot is already close to your start.';
    case 'unplowed': return 'Winter parking is unplowed. Check access locally.';
    case 'offline': return 'Connect and refresh to check this spot.';
    case 'start-unknown': return 'The forecast at your start is too uncertain to compare during this window.';
    case 'short-window': return 'The forecast window has less than 45 min of usable clear, dark sky.';
    case 'light': return 'Too light in the next six hours.';
    case 'cloudy': return 'No clear, dark hour in the next six hours.';
    default: return 'Cloud or fog forecasts are missing, old, or disagree.';
  }
}

function judgement(plan) {
  if (!navigator.onLine) return ['unknown', 'You’re offline', 'Showing saved checks. Connect and refresh before driving.'];
  const lead = plan.recommendation;
  if (lead?.spot) {
    const { start, readyBy, end } = lead.window;
    return ['clearer', `Clearer skies at ${name(lead)}`,
      `Forecast window ${range(start, end)}. Check the drive time in Maps. Be ready to look by ${time(readyBy)} for 45 min under clear skies.`];
  }
  if (lead) return ['stay', 'Stay here', `Clear and dark ${range(lead.window.start, lead.window.end)} in the forecast.`];
  if (plan.home.reason === 'unknown-sky' && !plan.home.hours.some(h => ['clear', 'obscured'].includes(h.state))) {
    return ['unknown', 'Can’t compare skies yet', 'The forecast at your start is missing, old, or uncertain. Refresh to recheck.'];
  }
  if (plan.home.reason === 'light' && plan.ruledOut.every(row => ['light', 'unplowed', 'already-here'].includes(row.reason))) {
    return ['none', 'Chase starts at dark', 'The sky stays too light in the next six hours.'];
  }
  return ['none', 'No clear window found', 'No checked spot has at least 45 min of forecast clear, dark sky in the next six hours.'];
}

function track(row, now) {
  const pct = stamp => Math.min(100, Math.max(0, 100 * (stamp - now) / (CHASE_HOURS * H)));
  const segment = (state, start, end) => pct(start) >= pct(end) ? '' :
    `<span class="cs-segment" data-sky="${state}" style="inset-inline:${pct(start).toFixed(2)}% ${(100 - pct(end)).toFixed(2)}%"></span>`;
  const w = row.window;
  return `<div class="cs-track" aria-hidden="true">${row.hours.map(h => segment(h.state, h.t, h.t + H)).join('')}${w ? segment('view', w.start, w.end) : ''}</div>`;
}

function timing(row) {
  const w = row.window;
  if (!w) return ruleOut(row);
  if (!row.spot) return `Clear and dark ${range(w.start, w.end)} · ${w.viewingMinutes} min here.`;
  return `Clear and dark ${range(w.start, w.end)}. <strong>Be ready to look by ${time(w.readyBy)}</strong> for 45 min under clear skies.`;
}

function freshness(row, now) {
  const age = stamp => {
    const minutes = Math.max(0, Math.floor((now - stamp) / 60e3));
    return minutes < 60 ? `${minutes} min ago` : `${Math.floor(minutes / 60)} h ago`;
  };
  const stamps = [
    row.cloudIssued && `MET Nordic run ${time(row.cloudIssued)} (${age(row.cloudIssued)})`,
    row.layersIssued && `MEPS run ${time(row.layersIssued)} (${age(row.layersIssued)})`,
    row.forecastFallback && 'Saved check'
  ].filter(Boolean);
  return stamps.length ? stamps.join(' · ') : 'Source times unavailable';
}

function spotCard(row, plan) {
  const s = row.spot, w = row.window, h = row.footing;
  const lead = plan.recommendation?.id === row.id;
  const sky = h.layers;
  const readings = h ? `Cloud ${percent(h.cloud)}${sky ? ` · low ${percent(sky.low)} · mid ${percent(sky.mid)} · high ${percent(sky.high)} · fog ${percent(sky.fog)}` : ''}` +
    (h.precip == null ? '' : ` · ${h.precip < .1 ? 'Dry forecast' : `${h.precip.toFixed(1)} mm precipitation`}`) : '';
  return `<li class="cs-card" data-best="${lead}" data-spot="${esc(row.id)}">
    <div class="cs-card-head"><h3>${esc(name(row))}${lead ? '<span class="cs-best">✓ Best</span>' : ''}</h3>${s ? `<span class="num">Allow ${s.walkMinutes} min to park and walk</span>` : ''}</div>
    <p class="cs-when">${timing(row)}</p>
    ${track(row, plan.now)}
    ${w ? `<p class="note">At ${time(w.start)} · ${esc(readings)}</p>` : ''}
    ${s ? `<div class="cs-acts">${external('Open in Google Maps', directionsUrl(s, plan.home.point))} ${external('Road status', ROAD_STATUS)} ${s.camera ? external(s.camera.label, s.camera.url) : ''}</div>` : ''}
    <p class="note">${esc(freshness(row, plan.now))}</p>
    <details data-spot-detail="${row.id}"><summary>${s ? 'Spot details' : 'Forecast details'}</summary>
      ${s ? `<p>${esc(s.access)} ${external('Access guide', s.source)}</p><p class="note num">${s.lat.toFixed(4)}, ${s.lon.toFixed(4)}</p>` : ''}
      <p class="note">Cloud and fog are forecast from hourly samples. Small gaps can move between updates.</p>
    </details>
  </li>`;
}

function ruledOut(row, plan) {
  return `<li><strong>${esc(name(row))}</strong><p>${esc(ruleOut(row))}</p><p class="note">${esc(freshness(row, plan.now))}</p>
    <p class="note">${external('Access guide', row.spot.source)} · ${external('Road status', ROAD_STATUS)}</p></li>`;
}

function proTable(plan) {
  const rows = [plan.home, ...plan.ranked, ...plan.ruledOut];
  return `<table class="tl"><caption class="sr">Hourly cloud cover by spot, Norway local time</caption>
    <thead><tr><th scope="col">Spot</th>${plan.home.hours.slice(0, CHASE_HOURS).map(h => `<th scope="col">${time(h.t)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(row => `<tr><th scope="row">${esc(name(row))}</th>${row.hours.slice(0, CHASE_HOURS).map(h => `<td>${percent(h.cloud)}</td>`).join('')}</tr>`).join('')}</tbody>
  </table>`;
}

export function initChase({ clockNow, sunAltitude, aurora, pickOrigin }) {
  const $ = id => document.getElementById(id);
  const card = $('chase');
  const links = [...document.querySelectorAll('[data-chase-link]')];
  const compare = $('cs-compare');
  let loc, data, pending = false, started = false, revision = 0, lastKey = '';
  let progressText = '';
  let checkedMinute = null, lastDecision = null, rendered = '', renderedOut = '';

  function write(id, value) {
    const node = $(id);
    if (node.textContent !== value) node.textContent = value;
  }

  function paint(force = false) {
    if (!inPilot(loc)) return;
    const now = clockNow();
    const minute = Math.floor(now / 60000);
    const plan = data && planChase(data, { now, altitude: sunAltitude, offline: !navigator.onLine });
    const outlook = aurora(plan?.recommendation?.window.start ?? now, loc);
    write('cs-aurora', outlook);
    if (!force && checkedMinute === minute) return;
    checkedMinute = minute;
    compare.setAttribute('aria-busy', String(pending));
    $('cs-check').setAttribute('aria-disabled', String(pending));
    write('cs-check', pending ? 'Checking…' : started ? 'Refresh chase' : 'Check nearby skies');
    const [decision, title, detail] = pending
      ? ['loading', 'Checking nearby skies…', progressText || 'Fetching hourly cloud and fog forecasts.']
      : plan ? judgement(plan) : started
        ? ['unknown', 'Chase data unavailable', 'Refresh to check MET Norway forecasts.']
        : ['idle', 'Find a clearer sky', 'Compare staying here with nearby viewing spots.'];
    card.dataset.decision = decision;
    write('cs-word', title);
    write('cs-sub', detail);
    const go = $('cs-go');
    const activeSpot = !pending && plan?.recommendation?.spot;
    if (!activeSpot && document.activeElement === go) $('cs-check').focus();
    go.hidden = !activeSpot;
    if (activeSpot) go.href = directionsUrl(activeSpot, plan.home.point);
    else go.removeAttribute('href');
    const display = Boolean(plan && !pending);
    compare.hidden = !display;
    $('cs-dismissed').hidden = !display || !plan.ruledOut.length;
    $('cs-pro-data').hidden = !display;
    $('cs-pro-note').hidden = display;
    const shortcut = $('s-chase');
    shortcut.hidden = !display || !plan.recommendation?.spot;
    if (!shortcut.hidden) write('s-chase', `Clearer sky · ${name(plan.recommendation)}`);
    if (!display) return;
    const proposal = [plan.home, ...plan.ranked];
    write('cs-compare-label', `Compare ${proposal.length} ${proposal.length === 1 ? 'option' : 'options'}`);
    write('cs-out-label', `Ruled out (${plan.ruledOut.length})`);
    if (lastDecision !== decision) compare.open = decision !== 'stay';
    lastDecision = decision;
    const list = proposal.map(row => spotCard(row, plan)).join('');
    if (list !== rendered) {
      const open = [...card.querySelectorAll('[data-spot-detail][open]')].map(el => el.dataset.spotDetail);
      const focused = document.activeElement.closest('[data-spot]');
      const focusIndex = focused ? [...focused.querySelectorAll('a, summary')].indexOf(document.activeElement) : -1;
      $('cs-list').innerHTML = list;
      rendered = list;
      for (const id of open) {
        const details = card.querySelector(`[data-spot-detail="${id}"]`);
        if (details) details.open = true;
      }
      if (focusIndex >= 0) (card.querySelector(`[data-spot="${focused.dataset.spot}"]`)?.querySelectorAll('a, summary')[focusIndex]
        || compare.querySelector('summary')).focus({ preventScroll: true });
    }
    const out = plan.ruledOut.map(row => ruledOut(row, plan)).join('');
    if (out !== renderedOut) {
      const focused = $('cs-out-list').contains(document.activeElement);
      $('cs-out-list').innerHTML = out;
      renderedOut = out;
      if (focused) $('cs-out-label').focus({ preventScroll: true });
    }
    write('cs-axis-end', time(now + CHASE_HOURS * H));
    $('cs-pro-data').innerHTML = proTable(plan);
  }

  async function check(force = false) {
    if (!inPilot(loc) || pending) return;
    const own = ++revision;
    started = true;
    try { sessionStorage.setItem('aw.chase.active', '1'); } catch { /* Storage is optional. */ }
    pending = true;
    progressText = '';
    paint(true);
    try {
      const next = await loadChase(loc, { refresh: force, onProgress: (checked, total) => {
        if (own !== revision || checked >= total) return;
        progressText = `Checked ${checked} of ${total} sky forecasts.`;
        write('cs-sub', progressText);
      } });
      if (own === revision) data = next;
    } catch {
      if (own === revision) data = null;
    } finally {
      if (own === revision) {
        pending = false;
        paint(true);
      }
    }
  }
  $('cs-check').addEventListener('click', () => check(started));
  $('cs-origin').addEventListener('click', pickOrigin);
  addEventListener('offline', () => paint(true));
  addEventListener('online', () => { if (started) check(true); });

  return {
    covers: inPilot,
    refresh() { if (started) check(true); },
    update(selected) {
      if (!selected) return;
      const key = `${selected.lat},${selected.lon}`;
      const changed = lastKey !== key;
      if (changed) {
        revision++;
        pending = false;
        data = null;
        lastDecision = null;
        compare.open = true;
        lastKey = key;
      }
      loc = selected;
      const pilot = inPilot(loc);
      card.hidden = $('cs-pro').hidden = !pilot;
      for (const link of links) link.hidden = !pilot;
      if (!pilot) {
        $('s-chase').hidden = true;
        return;
      }
      $('s-near').hidden = true;
      write('cs-from', loc.kind === 'city' ? `From ${loc.label.split(',')[0]} centre · Norway time` : `From your location · Norway time`);
      let sawChase = false;
      try { sawChase = sessionStorage.getItem('aw.chase.active') === '1'; } catch { /* Storage is optional. */ }
      if (location.hash === '#chase' && !started && !card.closest('main').hidden) {
        card.scrollIntoView({ block: 'start' });
        check();
      } else if (changed && (started || sawChase)) check();
      else paint(changed);
    }
  };
}
