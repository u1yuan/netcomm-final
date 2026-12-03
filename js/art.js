/*
 * Original inline-SVG art for DevNet Quest (no image files, no emoji in the UI chrome).
 *   DQ.art.icon(name, cls)  -> small icon that inherits currentColor
 *   DQ.art.netmap(zones)    -> Home hero: 8 module "zones" around a core router
 *   DQ.art.zoneState(c)     -> 'offline' | 'booting' | 'online' | 'hardened' from mastery counts
 *   DQ.art.pip(mood)        -> mascot "Pip", a small router-bot: idle | cheer | oops | sleepy
 * Colors come from CSS classes (see css/app.css), so both themes work.
 */
(function (DQ) {
  'use strict';

  const P = {
    flame: '<path d="M12 2.5c.6 3.1-1.2 4.9-2.7 6.6C7.8 10.8 6.5 12.5 6.5 15a5.5 5.5 0 0 0 11 0c0-2.2-1-3.9-2.1-5.1-.2 1.3-.9 2.3-2 2.8.7-2.9-.2-6.9-1.4-10.2Z" fill="currentColor"/><path d="M12 21a2.8 2.8 0 0 1-2.8-2.8c0-1.6 1.3-2.6 2.2-3.8.3 1 .9 1.6 1.7 1.9.4.2 1.7.8 1.7 1.9A2.8 2.8 0 0 1 12 21Z" fill="currentColor" opacity=".45"/>',
    heart: '<path d="M12 20.5s-7.5-4.6-7.5-10.1A4.4 4.4 0 0 1 12 7.6a4.4 4.4 0 0 1 7.5 2.8c0 5.5-7.5 10.1-7.5 10.1Z" fill="currentColor"/>',
    bolt: '<path d="M13.2 2 5 13.4h5.6L9.8 22 19 10.4h-5.7L13.2 2Z" fill="currentColor"/>',
    shield: '<path d="M12 2.5 4.5 5.4v5.8c0 4.8 3.2 8.6 7.5 10.3 4.3-1.7 7.5-5.5 7.5-10.3V5.4L12 2.5Z" fill="currentColor"/><path d="m8.6 12 2.4 2.4 4.6-4.8" fill="none" stroke="var(--surface-1)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
    freeze: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 2.5v19M3.8 7.3l16.4 9.4M3.8 16.7l16.4-9.4"/><path d="m9.5 4 2.5 2 2.5-2M9.5 20l2.5-2 2.5 2M4.6 10.3l3-.4-.9-2.9M19.4 13.7l-3 .4.9 2.9M4.6 13.7l3 .4-.9 2.9M19.4 10.3l-3-.4.9-2.9"/></g>',
    calendar: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/></g><rect x="7" y="12.5" width="3.2" height="3" rx=".8" fill="currentColor"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>',
    x: '<path d="m6.5 6.5 11 11m0-11-11 11" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    signal: '<g fill="currentColor"><rect x="3.5" y="15" width="3" height="5.5" rx="1"/><rect x="8.5" y="11" width="3" height="9.5" rx="1"/><rect x="13.5" y="7" width="3" height="13.5" rx="1"/><rect x="18.5" y="3.5" width="3" height="17" rx="1" opacity=".4"/></g>',
    gear: '<g fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v2.6M12 18.4V21M3 12h2.6M18.4 12H21M5.6 5.6l1.9 1.9M16.5 16.5l1.9 1.9M5.6 18.4l1.9-1.9M16.5 7.5l1.9-1.9" stroke-linecap="round"/><circle cx="12" cy="12" r="6.4"/></g>',
    book: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 6.5C10 5 7 4.5 3.5 5v13.5c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5Z"/><path d="M12 6.5V20"/></g>',
    map: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="m3.5 6 5.5-2 6 2 5.5-2v14l-5.5 2-6-2-5.5 2V6Z"/><path d="M9 4v14M15 6v14"/></g>',
    lock: '<g fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></g><circle cx="12" cy="15.5" r="1.5" fill="currentColor"/>',
    star: '<path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8L12 2.8Z" fill="currentColor"/>',
    crown: '<path d="m3.5 8 4.2 3.6L12 5l4.3 6.6L20.5 8l-1.6 10H5.1L3.5 8Z" fill="currentColor"/><rect x="5.1" y="19" width="13.8" height="2" rx="1" fill="currentColor" opacity=".6"/>',
    trophy: '<g fill="currentColor"><path d="M7 3.5h10v5.2a5 5 0 0 1-10 0V3.5Z"/><rect x="10.8" y="13" width="2.4" height="4"/><rect x="7.5" y="17.5" width="9" height="3" rx="1"/></g><path d="M7 5.5H4.2c0 3 1.2 4.5 3.1 4.8M17 5.5h2.8c0 3-1.2 4.5-3.1 4.8" fill="none" stroke="currentColor" stroke-width="1.6"/>',
    music: '<g fill="currentColor"><path d="M9 17.5V6l11-2.5v11.5" fill="none" stroke="currentColor" stroke-width="1.8"/><ellipse cx="6.8" cy="17.6" rx="2.6" ry="2.1"/><ellipse cx="17.8" cy="15.1" rx="2.6" ry="2.1"/></g>',
    musicOff: '<g fill="currentColor" opacity=".55"><path d="M9 17.5V6l11-2.5v11.5" fill="none" stroke="currentColor" stroke-width="1.8"/><ellipse cx="6.8" cy="17.6" rx="2.6" ry="2.1"/><ellipse cx="17.8" cy="15.1" rx="2.6" ry="2.1"/></g><path d="m3.5 3.5 17 17" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    play: '<path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.5-6.8a.8.8 0 0 0 0-1.4L9.2 4.5A.8.8 0 0 0 8 5.2Z" fill="currentColor"/>',
    exam: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8.5h7M8.5 12.5h7M8.5 16.5h4"/></g>',
    filter: '<path d="M4 5.5h16l-6.2 7.3v5.4l-3.6 2v-7.4L4 5.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    users: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5"/><circle cx="16.8" cy="9.5" r="2.6"/><path d="M16 14.6c2.3.1 4 1.6 4.5 4.4"/></g>',
    chart: '<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5h16"/><path d="m5 15.5 4.5-5 3.5 3 6-7"/></g>',
    retry: '<g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.2h-4.2"/></g>',
  };

  function icon(name, cls) {
    return `<svg class="ico ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${P[name] || ''}</svg>`;
  }

  // Mastery counts -> narrative zone state.
  function zoneState(c) {
    const t = Math.max(1, c.total);
    if (c.mastered / t >= 0.8) return 'hardened';
    if ((c.mastered + c.review) / t >= 0.5) return 'online';
    if (c.mastered + c.review + c.learning > 0) return 'booting';
    return 'offline';
  }
  // A single 0..1 "how online" number: mastered counts fully, reviewing mostly, learning a little.
  function zonePower(c) {
    const t = Math.max(1, c.total);
    return Math.min(1, (c.mastered + 0.6 * c.review + 0.2 * c.learning) / t);
  }

  /*
   * zones: [{ m, name, counts }]. Renders an 8-node ring topology around a core router.
   * Each node is focusable (role=button) and carries data-mod for click handling in app.js.
   */
  function netmap(zones) {
    const W = 340;
    const H = 274;
    const cx = W / 2;
    const cy = H / 2 - 2;
    const n = zones.length;
    const links = [];
    const nodes = [];
    zones.forEach((z, i) => {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      const x = cx + Math.cos(a) * 128;
      const y = cy + Math.sin(a) * 92;
      const st = zoneState(z.counts);
      const pw = zonePower(z.counts);
      const r = 21;
      const circ = 2 * Math.PI * (r + 4);
      links.push(`<line class="nm-link nm-${st}" x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`);
      if (st !== 'offline') links.push(`<circle class="nm-packet nm-${st}" r="2.6"><animateMotion dur="${(2.4 + i * 0.17).toFixed(2)}s" repeatCount="indefinite" path="M${cx},${cy} L${x.toFixed(1)},${y.toFixed(1)}"/></circle>`);
      const label = `Module ${z.m}: ${z.name}. Zone ${st}, ${Math.round(pw * 100)} percent online. Practice this module.`;
      nodes.push(`<g class="nm-node nm-${st}" data-mod="${z.m}" tabindex="0" role="button" aria-label="${label.replace(/"/g, '&quot;')}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
        <circle class="nm-halo" r="${r + 9}"/>
        <circle class="nm-track" r="${r + 4}"/>
        <circle class="nm-power" r="${r + 4}" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${(circ * (1 - pw)).toFixed(1)}" transform="rotate(-90)"/>
        <circle class="nm-body" r="${r}"/>
        <text class="nm-id" y="1">M${z.m}</text>
        <text class="nm-pct" y="${r + 19}">${Math.round(pw * 100)}%</text>
      </g>`);
    });
    const core = `<g class="nm-core" transform="translate(${cx} ${cy})">
      <circle class="nm-core-halo" r="30"/>
      <rect class="nm-core-body" x="-22" y="-14" width="44" height="28" rx="7"/>
      <g class="nm-core-leds"><circle cx="-11" cy="0" r="2.4"/><circle cx="-3.5" cy="0" r="2.4"/><circle cx="4" cy="0" r="2.4"/><circle cx="11.5" cy="0" r="2.4"/></g>
    </g>`;
    return `<svg class="netmap" viewBox="0 0 ${W} ${H}" role="group" aria-label="Network map: one zone per module">${links.join('')}${core}${nodes.join('')}</svg>`;
  }

  // Pip: an original little router-bot mascot. Moods change the face and antenna lights.
  function pip(mood, cls) {
    mood = mood || 'idle';
    const faces = {
      idle: '<circle cx="47" cy="58" r="5"/><circle cx="73" cy="58" r="5"/><path class="pip-mouth" d="M52 71q8 6 16 0"/>',
      cheer: '<path class="pip-mouth" d="M41 60q6-8 12 0M67 60q6-8 12 0"/><path class="pip-smile" d="M48 68q12 12 24 0Z"/>',
      oops: '<circle cx="47" cy="58" r="5"/><circle cx="73" cy="58" r="5"/><path class="pip-mouth" d="M53 73q7-4 14 0"/>',
      sleepy: '<path class="pip-mouth" d="M41 59h12M67 59h12"/><path class="pip-mouth" d="M55 72h10"/>',
    };
    const z = mood === 'sleepy' ? '<text class="pip-z" x="92" y="26">z</text><text class="pip-z pip-z2" x="101" y="15">z</text>' : '';
    return `<svg class="pip pip-${mood} ${cls || ''}" viewBox="0 0 120 120" aria-hidden="true">
      <ellipse class="pip-shadow" cx="60" cy="112" rx="30" ry="5"/>
      <g class="pip-bob">
        <path class="pip-ant" d="M40 30 34 14M80 30l6-16"/>
        <circle class="pip-led pip-led-a" cx="34" cy="12" r="5"/>
        <circle class="pip-led pip-led-b" cx="86" cy="12" r="5"/>
        <rect class="pip-body" x="18" y="28" width="84" height="68" rx="20"/>
        <rect class="pip-screen" x="29" y="40" width="62" height="44" rx="13"/>
        <g class="pip-face">${faces[mood] || faces.idle}</g>
        <g class="pip-ports"><rect x="34" y="99" width="10" height="7" rx="2"/><rect x="55" y="99" width="10" height="7" rx="2"/><rect x="76" y="99" width="10" height="7" rx="2"/></g>
      </g>${z}
    </svg>`;
  }

  DQ.art = { icon, netmap, pip, zoneState, zonePower };
})((window.DQ = window.DQ || {}));
