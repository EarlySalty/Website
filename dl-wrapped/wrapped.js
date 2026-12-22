const PALETTES = {
  gold:  { c1: '#f2b84b', c2: '#d4452f', c3: '#2fa898', accent: '#f6d58e' },
  rust:  { c1: '#ff5a3c', c2: '#3a6bff', c3: '#22e08a', accent: '#ff9b84' },
  teal:  { c1: '#2fe0bd', c2: '#2a5cff', c3: '#c6f25a', accent: '#8ff0d6' },
  neon:  { c1: '#ff3fa4', c2: '#7a3cff', c3: '#ff9b3d', accent: '#ff8fcb' },
  ghost: { c1: '#5fcfff', c2: '#3550ff', c3: '#a6ffef', accent: '#9fe3ff' },
  lime:  { c1: '#c6f25a', c2: '#ff4f63', c3: '#6a74ff', accent: '#d4f27a' },
  ember: { c1: '#ff8a3d', c2: '#b8233a', c3: '#ffd36b', accent: '#ffc27a' },
  night: { c1: '#3d4bff', c2: '#141a4a', c3: '#ff5a8a', accent: '#c9c4ff' },
}

const THEMES = {
  default: {
    title: 'Dein Jahr in der Cursed City',
    cold: ['{year}.', 'Die Stadt hat nie geschlafen.', 'Und du warst mittendrin.'],
    outro: 'Die nächste Runde wartet.',
  },
  2026: {
    title: 'Dein Jahr in der Cursed City',
    cold: ['2026.', 'Die Stadt hat nie geschlafen.', 'Und du warst mittendrin.'],
    outro: 'Wir sehen uns 2027.',
  },
}

const HEROES = ['abrams', 'apollo', 'bebop', 'billy', 'calico', 'celeste', 'drifter', 'dynamo', 'graves', 'grey_talon', 'haze', 'holliday', 'infernus', 'ivy', 'kelvin', 'lady_geist', 'lash', 'mcginnis', 'mina', 'mirage', 'mo_and_krill', 'paige', 'paradox', 'pocket', 'rem', 'seven', 'shiv', 'silver', 'sinclair', 'the_doorman', 'venator', 'victor', 'vindicta', 'viscous', 'vyper', 'warden', 'wraith', 'yamato']
const TILE_COLORS = ['#f6d58e', '#ff9b84', '#8ff0d6', '#ff8fcb', '#9fe3ff', '#d4f27a', '#ffc27a', '#c9c4ff']
const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
const SITE_URL = 'DEUTSCHE-DEADLOCK-COMMUNITY.DE/WRAPPED'
const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']

const $ = (id) => document.getElementById(id)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const nameHtml = (s) => esc(s).replace(/([_.\-])/g, '$1<wbr>')
const TWITCH_LINK_CHANNEL = 'https://discord.com/channels/1289721245281292288/1398021105339334666'
function fitText(root) {
  for (const el of root.querySelectorAll('.fit')) {
    for (const k of ['fontSize', 'overflowWrap', 'whiteSpace']) {
      const key = `fit${k}`
      if (el.dataset[key] === undefined) el.dataset[key] = el.style[k]
      el.style[k] = el.dataset[key]
    }
    const avail = el.clientWidth
    const used = el.scrollWidth
    if (!avail || used <= avail + 1) continue
    const fs = parseFloat(getComputedStyle(el).fontSize)
    const cq = ($('film')?.clientWidth || 400) / 100
    const floor = Math.max(3 * cq, Math.min(fs * 0.55, 4.5 * cq)) / fs
    const scale = Math.min(1, Math.max(floor, (avail / used) * 0.98))
    el.style.fontSize = `${fs * scale}px`
    if (used * scale <= avail) continue
    el.style.whiteSpace = 'normal'
    el.style.overflowWrap = 'anywhere'
  }
}
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const pos = (v) => num(v) !== null && v > 0
const list = (v, min = 1) => (Array.isArray(v) && v.length >= min ? v : null)
const fmt = (n, d = 0) => Number(n).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d })
const hoursOf = (sec) => sec / 3600
const fmtHours = (sec) => {
  const h = hoursOf(sec)
  return h >= 100 ? fmt(Math.round(h)) : h >= 10 ? fmt(h, 0) : fmt(h, 1)
}
const fmtDur = (sec) => {
  const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60)
  return h ? `${h} Std.${m ? ` ${m} Min.` : ''}` : `${m} Min.`
}
const fmtDate = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(+d) ? '' : `${d.getDate()}. ${MONTHS[d.getMonth()]}`
}
const initials = (name) => (String(name || '?').trim().match(/[\p{L}\p{N}]/u)?.[0] || '?').toUpperCase()
const heroSlug = (name) => String(name || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
const heroImg = (name) => (HEROES.includes(heroSlug(name)) ? `./assets/heroes/${heroSlug(name)}.png` : null)
const safeImg = (url) => (typeof url === 'string' && /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net|static-cdn\.jtvnw\.net)\//.test(url) ? url : null)

function reel(text, delay = 400) {
  const chars = [...String(text)]
  const digits = chars.filter((c) => /\d/.test(c)).length
  let k = 0
  const parts = chars.map((c) => {
    if (!/\d/.test(c)) return `<span class="reel__sep">${esc(c)}</span>`
    const i = digits - 1 - k++
    const strip = Array.from({ length: 20 }, (_, n) => `<span>${n % 10}</span>`).join('')
    return `<span class="reel__d"><span class="reel__s" style="--t:${10 + Number(c)};--i:${i};--rd:${delay}">${strip}</span></span>`
  })
  return `<span class="reel" aria-label="${esc(text)}">${parts.join('')}</span>`
}

const r = (d, extra = '', style = '') => `class="r ${extra}" style="--d:${d}${style ? `;${style}` : ''}"`

function avatar(person, i = 0, cls = '') {
  const img = safeImg(person?.avatar_url)
  const bg = TILE_COLORS[i % TILE_COLORS.length]
  return img
    ? `<span class="avatar ${cls}" style="--tile:${bg}" data-initials="${esc(initials(person?.name))}"><img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer"></span>`
    : `<span class="avatar ${cls}" style="--tile:${bg}">${esc(initials(person?.name))}</span>`
}

function avatarFallback(e) {
  const img = e.target
  const tile = img instanceof HTMLImageElement ? img.parentElement : null
  if (tile?.dataset.initials !== undefined) tile.textContent = tile.dataset.initials
}
document.addEventListener('error', avatarFallback, true)

function rankList(items, { value, meta, avatarOf, plain = false, delay = 500 } = {}) {
  return `<ol class="rank ${plain ? 'rank--plain' : ''}">${items.map((it, i) => `
    <li ${r(delay + i * 140)}>
      <span class="n">${i + 1}</span>
      ${plain ? '' : avatarOf ? avatarOf(it, i) : avatar(it, i)}
      <span><span class="name fit one">${nameHtml(it.name)}</span>${meta ? `<span class="meta">${esc(meta(it))}</span>` : ''}</span>
      <span class="val">${value ? esc(value(it)) : ''}</span>
    </li>`).join('')}</ol>`
}

function chronotype(h) {
  if (h >= 22 || h < 4) return { name: 'Nachteule', line: 'Wenn die Stadt schläft, bist du online.' }
  if (h < 10) return { name: 'Frühaufsteher', line: 'Kaffee, Lane, los. Respekt.' }
  if (h < 17) return { name: 'Tagschicht', line: 'Mittags schon im Voice? Wir verraten nichts.' }
  return { name: 'Feierabend-Zocker', line: 'Arbeit aus, Deadlock an.' }
}

function standing(x, where) {
  const rk = num(x?.rank)
  if (rk === 1) return `Niemand war ${where} aktiver als du: <b>Platz 1</b> der Community.`
  if (rk !== null && rk <= 25) return `Damit bist du auf <b>Platz ${fmt(rk)}</b> der ganzen Community.`
  if (num(x?.top_percent) !== null) return `Damit bist du unter den <b>Top ${fmt(x.top_percent)} %</b> der Community.`
  return pos(x?.sessions) ? `Verteilt auf <b>${fmt(x.sessions)} Sessions</b>.` : ''
}

const SCENES = [
  {
    id: 'cold', label: 'Prolog', pal: 'gold', aura: 'off', bars: 4,
    when: () => true,
    html: (d, { theme, year }) => `<div class="scene">
      ${theme.cold.map((l, i) => `<p class="coldline" data-line="${i}" style="opacity:0">${esc(l.replace('{year}', year))}</p>`).join('')}
    </div>`,
    enter(root, ctl) {
      root.querySelectorAll('.coldline').forEach((p, i) => ctl.at(300 + i * 1500, () => { p.style.opacity = ''; p.classList.add('r'); p.style.setProperty('--d', 0) }))
    },
  },
  {
    id: 'title', label: 'Titel', pal: 'gold', aura: 'bottom', bd: 'city', bars: 3,
    when: () => true,
    html: (d, { theme, year }) => `<div class="scene scene--bottom">
      <p ${r(200, 'kicker fit')}>Hey ${esc(d.user?.name || 'du')}</p>
      <h1 class="r r--stamp poster" style="--d:500;--rot:-4deg">${esc(theme.title).replace(/(Cursed City)/, '<em>$1</em>')}</h1>
      <p ${r(1500, 'mega mega--s', 'margin-top:5cqw')}>WRAPPED ${year}</p>
    </div>`,
  },
  {
    id: 'voice', label: 'Voice', pal: 'lime', aura: 'top', bars: 4,
    when: (d) => pos(d.discord?.voice?.seconds),
    html: (d) => {
      const v = d.discord.voice
      const days = v.seconds / 86400
      return `<div class="scene">
        <p ${r(100, 'title')}>Deine Zeit im Voice</p>
        <div class="mega">${reel(fmtHours(v.seconds), 500)}</div>
        <p ${r(1300, 'unit')}>Stunden</p>
        <p ${r(1900, 'lead')}>${days >= 1 ? `Zusammengerechnet sind das <b>${fmt(days, 1)} volle Tage</b>. ` : ''}${standing(v, 'im Voice')}</p>
      </div>`
    },
  },
  {
    id: 'longest', label: 'Marathon', pal: 'ember', aura: 'bottom', bd: 'alley', bars: 4,
    when: (d) => pos(d.discord?.voice?.longest?.seconds),
    html: (d) => {
      const l = d.discord.voice.longest
      const frac = Math.min(1, l.seconds / 43200)
      return `<div class="scene">
        <p ${r(100, 'kicker')}>Nur noch eine Runde …</p>
        <div ${r(250, 'clock r--zoom', `--off:${(289 * (1 - frac)).toFixed(1)}`)}>
          <svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="46"/><circle class="fg" cx="50" cy="50" r="46"/></svg>
          <b>${esc(fmtDur(l.seconds).replace(' Min.', '′').replace(' Std.', 'h'))}</b>
        </div>
        <p ${r(1200, 'title')}>Deine längste Session</p>
        <p ${r(1700, 'lead')}>${l.date ? `Am <b>${esc(fmtDate(l.date))}</b> hast du ` : 'Du hast '}<b>${esc(fmtDur(l.seconds))}</b> am Stück im Voice verbracht${l.channel ? `, und zwar in <b>${esc(l.channel)}</b>` : ''}.</p>
      </div>`
    },
  },
  {
    id: 'crew', label: 'Deine Crew', pal: 'rust', aura: 'top', bars: 5,
    when: (d) => list(d.discord?.voice?.buddies),
    html: (d) => {
      const b = d.discord.voice.buddies
      const tiles = []
      const heroes = [...HEROES].sort(() => Math.random() - 0.5)
      for (let i = 0; i < 36; i++) tiles.push(null)
      const STAR = 14
      const spots = [STAR, 8, 21, 3, 27, 16, 32, 10, 19, 25, 1, 34]
      b.slice(0, spots.length).forEach((p, i) => { tiles[spots[i]] = { p, i } })
      return `<div class="scene">
        <div class="crew">${tiles.map((t, i) => t
          ? `<span class="tile ${i === STAR ? 'star' : ''}" style="background:${TILE_COLORS[t.i % TILE_COLORS.length]}" data-initials="${esc(initials(t.p.name))}">${safeImg(t.p.avatar_url) ? `<img src="${esc(safeImg(t.p.avatar_url))}" alt="" referrerpolicy="no-referrer">` : esc(initials(t.p.name))}</span>`
          : `<span class="tile" style="background:linear-gradient(160deg,#3a332b,#15120f)"><img src="./assets/heroes/${heroes[i % heroes.length]}.png" alt="" loading="lazy"></span>`).join('')}
        </div>
        <div class="crew-caption" data-caption></div>
      </div>`
    },
    enter(root, ctl, d) {
      const v = d.discord.voice
      const top = v.buddies[0]
      const grid = root.querySelector('.crew')
      const tiles = [...grid.children]
      const cap = root.querySelector('[data-caption]')
      cap.innerHTML = `<p class="r kicker" style="--d:200">Im Voice warst du mit</p><p class="r title" style="--d:450">${pos(v.distinct_people) ? `${fmt(v.distinct_people)} verschiedenen Leuten` : 'deiner Crew'}</p>`
      ctl.every(300, 2600, 110, () => tiles[Math.floor(Math.random() * tiles.length)].classList.add('lit'))
      ctl.at(2900, () => {
        const star = grid.querySelector('.star')
        const g = grid.getBoundingClientRect(), s = star.getBoundingClientRect()
        star.style.setProperty('--fx', `${(g.left + g.width / 2) - (s.left + s.width / 2)}px`)
        star.style.setProperty('--fy', `${(g.top + g.height * 0.4) - (s.top + s.height / 2)}px`)
        star.classList.add('lit')
        grid.classList.add('is-focus')
        cap.innerHTML = ''
      })
      ctl.at(3900, () => {
        cap.innerHTML = `<p class="r kicker" style="--d:0">Dein Top-Buddy</p>
          <p class="r poster fit" style="--d:200;font-size:12cqw;transform:none">${esc(top.name)}</p>
          ${pos(top.seconds) ? `<p class="r lead" style="--d:700;margin-top:3cqw"><b>${esc(fmtHours(top.seconds))} Stunden</b> habt ihr zusammen im Voice verbracht.</p>` : ''}`
      })
    },
  },
  {
    id: 'crew-top', label: 'Top-Buddys', pal: 'rust', aura: 'top', bars: 4,
    when: (d) => list(d.discord?.voice?.buddies, 2),
    html: (d) => `<div class="scene scene--left">
      <p ${r(100, 'title', 'text-align:center')}>Deine Top-Buddys</p>
      ${rankList(d.discord.voice.buddies.slice(0, 5), { value: (p) => (pos(p.seconds) ? `${fmtHours(p.seconds)} h` : ''), meta: (p) => (p.top_channel ? `meist in ${p.top_channel}` : 'gemeinsam im Voice') })}
    </div>`,
  },
  {
    id: 'channel', label: 'Wohnzimmer', pal: 'teal', aura: 'top', bars: 4,
    when: (d) => list(d.discord?.voice?.top_channels),
    html: (d) => {
      const ch = d.discord.voice.top_channels
      return `<div class="scene">
        <p ${r(100, 'kicker')}>Dein Wohnzimmer</p>
        <p class="r r--stamp poster fit" style="--d:400;--rot:-3deg;font-size:13cqw">${esc(ch[0].name)}</p>
        ${pos(ch[0].seconds) ? `<p ${r(1100, 'lead', 'margin-top:6cqw')}><b>${esc(fmtHours(ch[0].seconds))} Stunden</b> hast du hier verbracht.</p>` : ''}
        ${ch.length > 1 ? rankList(ch.slice(1, 4).map((c) => ({ ...c })), { plain: true, value: (c) => (pos(c.seconds) ? `${fmtHours(c.seconds)} h` : ''), delay: 1600 }).replace('<ol class="rank rank--plain">', '<ol class="rank rank--plain" style="margin-top:8cqw" start="2">') : ''}
      </div>`
    },
  },
  {
    id: 'chat', label: 'Chat', pal: 'neon', aura: 'top', bars: 4,
    when: (d) => pos(d.discord?.text?.messages),
    html: (d) => {
      const t = d.discord.text
      return `<div class="scene">
        <p ${r(100, 'title')}>Deine Stimme im Chat</p>
        <div class="mega mega--m">${reel(fmt(t.messages), 400)}</div>
        <p ${r(1200, 'unit')}>Nachrichten</p>
        <p ${r(1700, 'lead')}>${pos(t.active_days) ? `An <b>${fmt(t.active_days)} Tagen</b> hast du geschrieben. ` : ''}${standing(t, 'im Chat')}</p>
        ${list(t.top_channels) ? `<p ${r(2300, 'sub')}>Am meisten in <b style="color:var(--bone)">#${esc(t.top_channels[0].name)}</b>${t.top_channels[1] ? ` und #${esc(t.top_channels[1].name)}` : ''}.</p>` : ''}
      </div>`
    },
  },
  {
    id: 'chat-crew', label: 'Chat-Crew', pal: 'neon', aura: 'top', bars: 4,
    when: (d) => list(d.discord?.text?.buddies, 2),
    html: (d) => `<div class="scene scene--left">
      <p ${r(100, 'title', 'text-align:center')}>Mit ihnen hast du am meisten geschrieben</p>
      ${rankList(d.discord.text.buddies.slice(0, 5), { value: (p) => (pos(p.conversations) ? fmt(p.conversations) : ''), meta: () => 'gemeinsame Gespräche' })}
    </div>`,
  },
  {
    id: 'rhythm', label: 'Rhythmus', pal: 'night', aura: 'top', bars: 4,
    when: (d) => list(d.discord?.rhythm?.by_hour, 24),
    html: (d) => {
      const h = d.discord.rhythm.by_hour
      const max = Math.max(...h, 1)
      const peak = num(d.discord.rhythm.peak_hour) ?? h.indexOf(max)
      const ct = chronotype(peak)
      const wd = num(d.discord.rhythm.peak_weekday)
      return `<div class="scene">
        <p ${r(100, 'kicker')}>Dein Rhythmus</p>
        <p class="r r--stamp poster fit" style="--d:350;--rot:-4deg;font-size:13cqw">${esc(ct.name)}</p>
        <div class="bars bars--hours">${h.map((v, i) => `<span class="b ${i === peak ? 'peak' : ''}" style="--h:${Math.max(3, (v / max) * 100)}%;--k:${i}"><i></i>${i % 6 === 0 ? `<small>${i}h</small>` : ''}</span>`).join('')}</div>
        <p ${r(1900, 'lead', 'margin-top:7cqw')}>Am aktivsten um <b>${peak} Uhr</b>${wd !== null ? `, am liebsten am <b>${WEEKDAYS[wd]}</b>` : ''}. ${esc(ct.line)}</p>
      </div>`
    },
  },
  {
    id: 'months', label: 'Dein Jahr', pal: 'gold', aura: 'top', bars: 3,
    when: (d) => list(d.discord?.months, 12),
    html: (d) => {
      const m = d.discord.months.map((x) => (x?.voice_seconds || 0) / 60 + (x?.messages || 0) * 2)
      const max = Math.max(...m, 1)
      const peak = m.indexOf(max)
      return `<div class="scene">
        <p ${r(100, 'title')}>Dein Jahr, Monat für Monat</p>
        <div class="bars">${m.map((v, i) => `<span class="b ${i === peak ? 'peak' : ''}" style="--h:${Math.max(2, (v / max) * 100)}%;--k:${i}"><i></i><small>${MONTHS[i].slice(0, 3)}</small></span>`).join('')}</div>
        <p ${r(1700, 'lead', 'margin-top:9cqw')}>Dein stärkster Monat war der <b>${MONTHS[peak]}</b>.${pos(d.discord.streak_days) && d.discord.streak_days >= 3 ? ` Deine längste Serie im ganzen Jahr: <b>${fmt(d.discord.streak_days)} Tage</b> am Stück im Voice.` : ''}</p>
      </div>`
    },
  },
  {
    id: 'twitch', label: 'Twitch', pal: 'neon', aura: 'bottom', bd: 'club', bars: 3,
    when: (d) => pos(d.twitch?.watch_minutes) || pos(d.twitch?.chat_messages),
    html: (d) => {
      const t = d.twitch
      const big = pos(t.watch_minutes) ? { v: fmtHours(t.watch_minutes * 60), u: 'Stunden zugeschaut' } : { v: fmt(t.chat_messages), u: 'Chat-Nachrichten' }
      return `<div class="scene scene--bottom">
        <p ${r(100, 'kicker')}>Auf Twitch</p>
        <div class="mega mega--m">${reel(big.v, 400)}</div>
        <p ${r(1100, 'unit')}>${big.u}</p>
        <p ${r(1600, 'lead')}>${pos(t.channels) ? `Bei <b>${fmt(t.channels)} Streamern</b> aus unserer Community warst du dabei.` : ''}${pos(t.chat_messages) && pos(t.watch_minutes) ? ` Und hast <b>${fmt(t.chat_messages)} Nachrichten</b> in die Chats gehauen.` : ''}</p>
      </div>`
    },
  },
  {
    id: 'twitch-top', label: 'Top-Streamer', pal: 'neon', aura: 'top', bars: 2.5,
    when: (d) => list(d.twitch?.top_channels),
    html: (d) => `<div class="scene scene--left">
      <p ${r(100, 'title', 'text-align:center')}>Deine Top-Streamer</p>
      ${rankList(d.twitch.top_channels.slice(0, 5), {
        value: (c) => (pos(c.minutes) ? `${fmtHours(c.minutes * 60)} h` : pos(c.messages) ? fmt(c.messages) : ''),
        meta: (c) => [pos(c.messages) ? `${fmt(c.messages)} Nachrichten` : '', pos(c.days) ? `an ${fmt(c.days)} Tagen` : ''].filter(Boolean).join(' · ') || 'zugeschaut',
        avatarOf: (c, i) => avatar(c, i + 3),
      })}
    </div>`,
  },
  {
    id: 'streamer', label: 'On Air', pal: 'ghost', aura: 'top', bars: 2.5,
    when: (d) => pos(d.twitch?.as_streamer?.stream_seconds),
    html: (d) => {
      const s = d.twitch.as_streamer
      return `<div class="scene">
        <p ${r(100, 'kicker')}>On Air</p>
        <p ${r(250, 'title')}>Du hast selbst gestreamt</p>
        <div class="mega mega--m">${reel(fmtHours(s.stream_seconds), 500)}</div>
        <p ${r(1200, 'unit')}>Stunden live</p>
        <div class="stats">
          ${pos(s.sessions) ? `<div ${r(1600, 'stat')}><b>${fmt(s.sessions)}</b><span>Streams</span></div>` : ''}
          ${pos(s.peak_viewers) ? `<div ${r(1750, 'stat')}><b>${fmt(s.peak_viewers)}</b><span>Peak-Viewer</span></div>` : ''}
          ${pos(s.raids_received) ? `<div ${r(1900, 'stat')}><b>${fmt(s.raids_received)}</b><span>Raids bekommen</span></div>` : ''}
          ${pos(s.raids_sent) ? `<div ${r(2050, 'stat')}><b>${fmt(s.raids_sent)}</b><span>Raids geschickt</span></div>` : ''}
        </div>
      </div>`
    },
  },
  {
    id: 'stammgaeste', label: 'Stammgäste', pal: 'ghost', aura: 'top', bars: 2.5,
    when: (d) => list(d.twitch?.as_streamer?.top_chatters, 3),
    html: (d) => {
      const s = d.twitch.as_streamer
      return `<div class="scene scene--left">
        <p ${r(100, 'kicker', 'text-align:center')}>In deinem Chat</p>
        <p ${r(250, 'title', 'text-align:center')}>Deine Stammgäste</p>
        ${rankList(s.top_chatters.slice(0, 5), { value: (c) => fmt(c.messages), meta: () => 'Nachrichten bei dir', avatarOf: (c, i) => avatar(c, i + 5) })}
        ${pos(s.unique_chatters) ? `<p ${r(1400, 'sub', 'text-align:center;margin-top:5cqw')}><b style="color:var(--bone)">${fmt(s.unique_chatters)} Leute</b> haben dieses Jahr bei dir geschrieben.</p>` : ''}
      </div>`
    },
  },
  {
    id: 'games', label: 'Deadlock', pal: 'ember', aura: 'top', bars: 2.5,
    when: (d) => pos(d.deadlock?.games),
    html: (d) => {
      const g = d.deadlock
      const wr = num(g.winrate)
      return `<div class="scene">
        <p ${r(100, 'title')}>Deine Matches</p>
        <div class="mega">${reel(fmt(g.games), 400)}</div>
        <p ${r(1100, 'unit')}>Spiele${pos(g.seconds) ? ` · ${fmtHours(g.seconds)} Stunden` : ''}</p>
        <div class="duo">
          ${wr !== null ? `<div class="ring r r--zoom" style="--d:1500;--off:${(264 * (1 - wr / 100)).toFixed(1)}"><svg viewBox="0 0 100 100"><circle class="bg" cx="50" cy="50" r="42"/><circle class="fg" cx="50" cy="50" r="42"/></svg><b>${fmt(wr, 0)}%</b></div>` : ''}
          ${pos(g.kills) ? `<div ${r(1800, 'kda')}>${fmt(g.kills)} <small>Kills</small>${fmt(g.deaths || 0)} <small>Tode</small>${fmt(g.assists || 0)} <small>Assists</small></div>` : ''}
        </div>
      </div>`
    },
  },
  {
    id: 'hero', label: 'Main', pal: 'teal', aura: 'top', bars: 2.5,
    when: (d) => list(d.deadlock?.top_heroes),
    html: (d) => {
      const h = d.deadlock.top_heroes
      const img = heroImg(h[0].name)
      return `<div class="scene">
        <div class="herocover r r--zoom" style="--d:200" data-word="${esc(h[0].name)}">${img ? `<img src="${img}" alt="">` : ''}</div>
        <p ${r(900, 'kicker')}>Dein Main</p>
        <p class="r r--stamp poster fit" style="--d:1100;--rot:-3deg;font-size:13cqw">${esc(h[0].name)}</p>
        <p ${r(1700, 'lead', 'margin-top:4cqw')}><b>${fmt(h[0].games)} Spiele</b>${num(h[0].winrate) !== null ? ` · ${fmt(h[0].winrate)} % Siege` : ''}${h[1] ? `. Danach: ${h.slice(1, 3).map((x) => esc(x.name)).join(' und ')}.` : '.'}</p>
      </div>`
    },
  },
  {
    id: 'rank', label: 'Rang', pal: 'gold', aura: 'top', bars: 2,
    when: (d) => d.deadlock?.rank?.latest?.rank,
    html: (d) => {
      const k = d.deadlock.rank
      const steps = [['Start', k.first], ['Bester', k.best], ['Jetzt', k.latest]].filter(([, v]) => v?.rank)
      return `<div class="scene">
        <p ${r(100, 'kicker')}>Deine Rang-Reise</p>
        <p class="r r--stamp poster fit" style="--d:400;--rot:-4deg;font-size:12cqw">${esc(k.best?.rank || k.latest.rank)}</p>
        <div class="journey">${steps.map(([l, v], i) => `${i ? `<span ${r(1300 + i * 200, 'arrow')}>›</span>` : ''}<div ${r(1200 + i * 200, 'step')}><b class="fit">${esc(v.rank)}</b><small>${l}${v.date ? ` · ${esc(fmtDate(v.date))}` : ''}</small></div>`).join('')}</div>
      </div>`
    },
  },
  {
    id: 'extras', label: 'Highlights', pal: 'lime', aura: 'top', bars: 2,
    when: (d) => pos(d.community_points?.points) || pos(d.clips?.podiums) || d.discord?.joined_at,
    html: (d) => `<div class="scene">
      <p ${r(100, 'title')}>Noch mehr von dir</p>
      <div class="stats">
        ${d.discord?.joined_at ? `<div ${r(500, 'stat')}><b>${esc(new Date(d.discord.joined_at).getFullYear())}</b><span>dabei seit ${esc(fmtDate(d.discord.joined_at))}</span></div>` : ''}
        ${pos(d.community_points?.points) ? `<div ${r(650, 'stat')}><b>${fmt(d.community_points.points)}</b><span>Community-Punkte</span></div>` : ''}
        ${pos(d.clips?.podiums) ? `<div ${r(800, 'stat')}><b>${fmt(d.clips.podiums)}</b><span>Clip-Podestplätze${pos(d.clips.wins) ? ` · ${fmt(d.clips.wins)}× Platz 1` : ''}</span></div>` : ''}
        ${pos(d.discord?.voice?.sessions) ? `<div ${r(950, 'stat')}><b>${fmt(d.discord.voice.sessions)}</b><span>Voice-Sessions</span></div>` : ''}
      </div>
    </div>`,
  },
  {
    id: 'community', label: 'Wir', pal: 'ghost', aura: 'bottom', bd: 'ghost', bars: 3.5,
    when: (d) => d.community && (pos(d.community.voice_seconds) || pos(d.community.messages)),
    html: (d, { year }) => {
      const c = d.community
      return `<div class="scene">
        <p ${r(100, 'kicker')}>Und wir alle zusammen</p>
        <p class="r r--stamp poster" style="--d:350;--rot:-4deg">Wir. <em>${year}.</em></p>
        <div class="stats">
          ${pos(c.voice_seconds) ? `<div ${r(1000, 'stat')}><b>${reel(fmt(Math.round(hoursOf(c.voice_seconds))), 1100)}</b><span>Stunden im Voice</span></div>` : ''}
          ${pos(c.messages) ? `<div ${r(1150, 'stat')}><b>${reel(fmt(c.messages), 1250)}</b><span>Nachrichten</span></div>` : ''}
          ${pos(c.active_members) ? `<div ${r(1300, 'stat')}><b>${reel(fmt(c.active_members), 1400)}</b><span>aktive Mitglieder</span></div>` : ''}
          ${pos(c.stream_hours) ? `<div ${r(1450, 'stat')}><b>${reel(fmt(Math.round(c.stream_hours)), 1550)}</b><span>Stunden Deadlock live</span></div>` : ''}
          ${pos(c.partners) ? `<div ${r(1600, 'stat')}><b>${reel(fmt(c.partners), 1700)}</b><span>Partner-Streamer</span></div>` : ''}
          ${pos(c.raids) ? `<div ${r(1750, 'stat')}><b>${reel(fmt(c.raids), 1850)}</b><span>Raids in der Community</span></div>` : ''}
          ${pos(c.new_members) ? `<div ${r(1900, 'stat')}><b>${reel(fmt(c.new_members), 2000)}</b><span>neue Mitglieder</span></div>` : ''}
        </div>
      </div>`
    },
  },
  {
    id: 'thanks', label: 'Danke', pal: 'ember', aura: 'top', bars: 4,
    when: (d) => d.community?.message,
    html: (d) => `<div class="scene scene--left">
      <p ${r(100, 'kicker')}>Eine Nachricht für dich</p>
      <p ${r(400, 'r--fade letter')}>${esc(d.community.message)}</p>
      ${d.community.signature ? `<p ${r(1600, 'sign')}>${esc(d.community.signature)}</p>` : ''}
    </div>`,
  },
  {
    id: 'summary', label: 'Dein Wrapped', pal: 'rust', aura: 'top', bars: Infinity,
    when: () => true,
    html: (d, { year, theme }) => {
      const buddies = (d.discord?.voice?.buddies || []).slice(0, 5)
      const streamers = (d.twitch?.top_channels || []).slice(0, 5)
      const heroes = (d.deadlock?.top_heroes || []).slice(0, 5)
      const left = buddies.length ? ['Top-Buddys', buddies] : heroes.length ? ['Top-Helden', heroes] : null
      const right = streamers.length ? ['Top-Streamer', streamers] : heroes.length && left?.[0] !== 'Top-Helden' ? ['Top-Helden', heroes] : (d.discord?.text?.top_channels || []).length ? ['Top-Chats', d.discord.text.top_channels.slice(0, 5)] : null
      const big = pos(d.discord?.voice?.seconds) ? ['Voice-Stunden', fmtHours(d.discord.voice.seconds)] : pos(d.discord?.text?.messages) ? ['Nachrichten', fmt(d.discord.text.messages)] : pos(d.twitch?.watch_minutes) ? ['Twitch-Stunden', fmtHours(d.twitch.watch_minutes * 60)] : null
      const word = heroes[0] ? ['Main', heroes[0].name] : d.discord?.rhythm?.by_hour ? ['Typ', chronotype(num(d.discord.rhythm.peak_hour) ?? 0).name] : d.discord?.voice?.top_channels?.[0] ? ['Wohnzimmer', d.discord.voice.top_channels[0].name] : null
      return `<div class="scene summary">
        <div class="face r" style="--d:100">${avatar(d.user, 0)}<div><small>Wrapped ${year}</small><b class="fit one">${esc(d.user?.name || 'Du')}</b></div></div>
        <div class="cols">
          ${left ? `<div class="r" style="--d:300"><h4>${left[0]}</h4><ol>${left[1].map((x) => `<li class="fit one">${nameHtml(x.name)}</li>`).join('')}</ol></div>` : ''}
          ${right ? `<div class="r" style="--d:450"><h4>${right[0]}</h4><ol>${right[1].map((x) => `<li class="fit one">${nameHtml(x.name)}</li>`).join('')}</ol></div>` : ''}
          ${big ? `<div class="r" style="--d:600"><h4>${big[0]}</h4><div class="big">${esc(big[1])}</div></div>` : ''}
          ${word ? `<div class="r" style="--d:750"><h4>${word[0]}</h4><div class="bigtext fit">${esc(word[1])}</div></div>` : ''}
        </div>
        <div class="actions r" style="--d:1100">
          <button class="btn" type="button" data-share>Bild speichern</button>
          <button class="btn btn--ghost" type="button" data-replay>Nochmal</button>
        </div>
        ${linkHints(d)}
        <p class="r sub" style="--d:1300;text-align:center">${esc(theme.outro)}</p>
        <p class="r credit" style="--d:1400">Musik: <a href="https://freesound.org/people/Johnnie_Holiday/sounds/704714/" target="_blank" rel="noopener">Drift Phonk Beat</a> von Johnnie_Holiday, <a href="https://creativecommons.org/licenses/by/4.0/deed.de" target="_blank" rel="noopener">CC BY 4.0</a>, gekürzt</p>
      </div>`
    },
    enter(root, ctl, d, api) {
      root.querySelector('[data-replay]')?.addEventListener('click', (e) => { e.stopPropagation(); api.go(0) })
      root.querySelector('[data-share]')?.addEventListener('click', (e) => { e.stopPropagation(); shareImage(d, api.year).catch(() => {}) })
    },
  },
]

function drawFit(g, text, x, y, maxW, weight, size, family) {
  let px = size
  const font = () => { g.font = `${weight} ${px}px ${family}` }
  font()
  while (g.measureText(text).width > maxW && px > size * 0.55) { px -= 2; font() }
  let t = String(text)
  while (g.measureText(t).width > maxW && [...t].length > 2) t = `${[...t].slice(0, -2).join('')}…`
  g.fillText(t, x, y)
}

async function shareImage(d, year) {
  await Promise.all(['700 80px Skranji', '700 80px "Barlow Condensed"', '700 40px Sora', '400 40px Sora'].map((f) => document.fonts.load(f).catch(() => {})))
  const W = 1080, H = 1920
  const c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')
  const p = PALETTES.rust
  g.fillStyle = '#0d0c0b'; g.fillRect(0, 0, W, H)
  g.filter = 'blur(90px)'
  for (const [x, y, rad, col] of [[200, 120, 520, p.c1], [880, 60, 480, p.c2], [560, 420, 380, p.c3]]) {
    const gr = g.createRadialGradient(x, y, 0, x, y, rad); gr.addColorStop(0, col); gr.addColorStop(1, 'transparent')
    g.fillStyle = gr; g.fillRect(0, 0, W, H)
  }
  g.filter = 'none'
  const fade = g.createLinearGradient(0, 300, 0, 900); fade.addColorStop(0, '#0d0c0b00'); fade.addColorStop(1, '#0d0c0b')
  g.fillStyle = fade; g.fillRect(0, 300, W, 600)
  const A = p.accent
  g.fillStyle = A; g.font = '700 46px "Barlow Condensed"'; g.fillText(`DEADLOCK WRAPPED ${year}`, 90, 760)
  g.fillStyle = '#f2eee6'; drawFit(g, String(d.user?.name || 'Du'), 90, 880, W - 180, 700, 108, 'Skranji')
  const col = (title, items, x, y) => {
    g.fillStyle = '#b9b1a4'; g.font = '400 34px Sora'; g.fillText(title, x, y)
    g.fillStyle = A
    const maxW = x < W / 2 ? W / 2 - x - 40 : W - 80 - x
    items.slice(0, 5).forEach((it, i) => drawFit(g, `${i + 1}  ${it.name}`, x, y + 70 + i * 62, maxW, 700, 44, 'Sora'))
  }
  const buddies = d.discord?.voice?.buddies || [], streamers = d.twitch?.top_channels || [], heroes = d.deadlock?.top_heroes || []
  if (buddies.length) col('Top-Buddys', buddies, 90, 1020)
  if (streamers.length) col('Top-Streamer', streamers, 580, 1020); else if (heroes.length) col('Top-Helden', heroes, 580, 1020)
  const stat = (title, val, x, y, font) => { g.fillStyle = '#b9b1a4'; g.font = '400 34px Sora'; g.fillText(title, x, y); g.fillStyle = A; g.font = font; g.fillText(val, x, y + 100) }
  if (pos(d.discord?.voice?.seconds)) stat('Voice-Stunden', fmtHours(d.discord.voice.seconds), 90, 1460, '700 120px "Barlow Condensed"')
  if (pos(d.discord?.text?.messages)) stat('Nachrichten', fmt(d.discord.text.messages), 580, 1460, '700 120px "Barlow Condensed"')
  g.fillStyle = A; g.font = '700 46px "Barlow Condensed"'; g.textAlign = 'right'; g.fillText(SITE_URL, W - 80, H - 90)
  const blob = await new Promise((res) => c.toBlob(res, 'image/png'))
  const file = new File([blob], `deadlock-wrapped-${year}.png`, { type: 'image/png' })
  if (isHandheld() && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file], title: `Mein Deadlock Wrapped ${year}` }) } catch (e) { if (e?.name === 'AbortError') return }
  }
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file.name })
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

function isHandheld() {
  if (navigator.userAgentData?.mobile === true) return true
  return matchMedia('(pointer: coarse)').matches
}

const MUTE_KEY = 'wrapped-muted'
const MUSIC_VOLUME = 0.6
const THEME_BAR = 240 / 155
const SCORE = {
  theme: { from: 0, bar: THEME_BAR, step: THEME_BAR },
  phonk: { from: 40 * THEME_BAR, bar: 2.5, step: 1.25 },
}
const CUT_LEAD = 0.2

function readMuted() {
  try { return localStorage.getItem(MUTE_KEY) === '1' } catch { return false }
}

function storeMuted(muted) {
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0') } catch {}
}

function createMusic(film) {
  const audio = $('music'), btn = $('btn-sound')
  if (!audio || !btn) return
  let muted = readMuted(), resume = false, fade = 0, part = SCORE.theme
  const fadeTo = (target, ms, done) => {
    clearInterval(fade)
    const from = audio.volume, start = performance.now()
    fade = setInterval(() => {
      const k = Math.min(1, (performance.now() - start) / ms)
      audio.volume = from + (target - from) * k
      if (k < 1) return
      clearInterval(fade)
      done?.()
    }, 30)
  }
  const render = () => {
    const silent = muted || audio.paused
    film.classList.toggle('is-muted', silent)
    btn.setAttribute('aria-label', silent ? 'Ton an' : 'Ton aus')
  }
  const start = (ms) => {
    audio.volume = 0
    audio.play()
      .then(() => { if (muted) audio.pause(); else fadeTo(MUSIC_VOLUME, ms) })
      .catch(render)
  }
  const play = () => {
    if (muted || document.hidden) return
    if (audio.paused) return start(1800)
    fadeTo(MUSIC_VOLUME, 600)
  }
  const cue = (nextPart, offset) => {
    if (nextPart === part) return
    part = nextPart
    const t = audio.currentTime - part.from
    if (!audio.paused && t > -0.5 && t < 1) return
    audio.currentTime = part.from + offset
    if (audio.paused || muted) return
    audio.volume = 0
    fadeTo(MUSIC_VOLUME, 80)
  }
  const clock = () => {
    if (muted || audio.paused) return null
    if (part === SCORE.theme && audio.currentTime >= SCORE.phonk.from) audio.currentTime = part.from
    return audio.currentTime - part.from
  }
  audio.addEventListener('ended', () => { audio.currentTime = part.from; start(80) })
  const stop = () => fadeTo(0, 400, () => audio.pause())
  const onGesture = (e) => {
    if (e.target?.closest?.('#btn-sound')) return
    if (audio.paused) play()
  }
  for (const type of ['pointerup', 'click', 'keydown', 'touchend']) document.addEventListener(type, onGesture, { capture: true, passive: true })
  btn.addEventListener('click', (e) => {
    e.stopPropagation()
    if (!muted && audio.paused) return play()
    muted = !muted
    storeMuted(muted)
    render()
    if (muted) stop()
    else play()
  })
  for (const type of ['play', 'playing', 'pause', 'ended']) audio.addEventListener(type, render)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { resume = !audio.paused; clearInterval(fade); audio.pause() }
    else if (resume) play()
  })
  render()
  btn.hidden = false
  return { cue, clock }
}

const partOf = (scene) => (SCENES.indexOf(scene) >= SCENES.findIndex((s) => s.id === 'months') ? SCORE.phonk : SCORE.theme)

function sceneDue(part, ms, elapsed, t) {
  if (t === null) return elapsed >= ms
  const half = part.step * 500
  return elapsed >= ms - half && (part.step - (t % part.step) <= CUT_LEAD || elapsed >= ms + half)
}

function createPlayer(data, year) {
  const theme = { ...THEMES.default, ...(THEMES[year] || {}) }
  const ctx = { theme, year }
  const scenes = SCENES.filter((s) => { try { return !!s.when(data) } catch { return false } })
  const film = $('film'), stage = $('stage'), progress = $('progress'), backdrop = $('backdrop')
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let idx = -1, elapsed = 0, last = 0, paused = false, cues = [], current = null

  progress.innerHTML = scenes.map(() => '<span></span>').join('')
  const bars = [...progress.children]

  const ctl = {
    at: (ms, fn) => cues.push({ at: reduced ? 0 : ms, fn, done: false }),
    every: (from, to, step, fn) => { if (!reduced) for (let t = from; t <= to; t += step) cues.push({ at: t, fn, done: false }) },
  }
  const api = { go: (i) => go(i), year }

  function setBackdrop(name) {
    const prev = backdrop.querySelector('.bd.is-on')
    if (prev?.dataset.name === name) return
    prev?.classList.remove('is-on')
    setTimeout(() => prev?.remove(), 1300)
    if (!name) return
    const bd = document.createElement('div')
    bd.className = 'bd'; bd.dataset.name = name
    bd.innerHTML = `<img src="./assets/world/${name}-1920.webp" srcset="./assets/world/${name}-960.webp 960w, ./assets/world/${name}-1920.webp 1920w" sizes="100vh" alt="">`
    backdrop.appendChild(bd)
    requestAnimationFrame(() => requestAnimationFrame(() => bd.classList.add('is-on')))
  }

  function go(i) {
    i = Math.max(0, Math.min(scenes.length - 1, i))
    const s = scenes[i]
    idx = i; elapsed = 0; cues = []
    const pal = PALETTES[s.pal] || PALETTES.gold
    const root = document.documentElement
    for (const k of ['c1', 'c2', 'c3', 'accent']) root.style.setProperty(`--${k}`, pal[k])
    film.dataset.aura = s.aura || 'top'
    const part = partOf(s)
    music?.cue(part, scenes.slice(0, i).filter((x) => partOf(x) === part).reduce((sum, x) => sum + x.bars * part.bar, 0))
    setBackdrop(s.bd)
    bars.forEach((b, k) => { b.classList.toggle('done', k < i); b.style.setProperty('--p', k < i ? 1 : 0) })
    $('scene-label').textContent = `${String(i + 1).padStart(2, '0')} / ${String(scenes.length).padStart(2, '0')} · ${s.label}`

    if (current) { const old = current; old.classList.remove('is-on'); old.classList.add('is-out'); setTimeout(() => old.remove(), 700) }
    const tpl = document.createElement('template')
    tpl.innerHTML = s.html(data, ctx).trim()
    const el = tpl.content.firstElementChild
    stage.appendChild(el)
    current = el
    new MutationObserver((recs) => { for (const m of recs) if (m.addedNodes.length) fitText(m.target) }).observe(el, { childList: true, subtree: true })
    fitText(el)
    document.fonts?.ready.then(() => { if (el.isConnected) fitText(el) })
    s.enter?.(el, ctl, data, api)
    requestAnimationFrame(() => requestAnimationFrame(() => { fitText(el); el.classList.add('is-on') }))
  }

  addEventListener('resize', () => { if (current) fitText(current) })
  const next = () => (idx < scenes.length - 1 ? go(idx + 1) : null)
  const prev = () => go(elapsed > 1800 || idx === 0 ? idx : idx - 1)
  const setPaused = (p) => { paused = p; film.classList.toggle('is-paused', p); $('btn-pause').setAttribute('aria-label', p ? 'Abspielen' : 'Pause') }

  function tick(t) {
    const dt = last ? Math.min(100, t - last) : 0
    last = t
    const beat = music?.clock() ?? null
    if (!paused && idx >= 0) {
      elapsed += dt
      for (const c of cues) if (!c.done && elapsed >= c.at) { c.done = true; c.fn() }
      const s = scenes[idx]
      const part = partOf(s), ms = s.bars * part.bar * 1000
      if (Number.isFinite(ms)) {
        bars[idx].style.setProperty('--p', Math.min(1, elapsed / ms))
        if (sceneDue(part, ms, elapsed, beat)) next()
      } else bars[idx].style.setProperty('--p', 1)
    }
    requestAnimationFrame(tick)
  }

  let holdTimer = null, held = false
  for (const [id, fn] of [['tap-prev', prev], ['tap-next', next]]) {
    const z = $(id)
    z.hidden = false
    z.addEventListener('pointerdown', () => { held = false; holdTimer = setTimeout(() => { held = true; setPaused(true) }, 240) })
    z.addEventListener('pointerup', () => { clearTimeout(holdTimer); if (held) setPaused(false); else fn() })
    z.addEventListener('pointerleave', () => { clearTimeout(holdTimer); if (held) { held = false; setPaused(false) } })
    z.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn() } })
  }
  $('btn-next').addEventListener('click', next)
  $('btn-prev').addEventListener('click', prev)
  $('btn-pause').addEventListener('click', () => setPaused(!paused))
  $('btn-pause').hidden = false
  $('deck').hidden = false
  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') next()
    else if (e.key === 'ArrowLeft') prev()
    else if (e.key === ' ' && e.target === document.body) { e.preventDefault(); setPaused(!paused) }
  })
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true) })
  let sx = 0
  film.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX }, { passive: true })
  film.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 60) (dx < 0 ? next : prev)() }, { passive: true })

  const music = createMusic(film)
  go(Math.min(Number(new URLSearchParams(location.search).get('scene')) || 0, scenes.length - 1))
  requestAnimationFrame(tick)
  return api
}

function linkHints(d) {
  const twitch = d.links?.twitch === false
  const steam = d.links?.steam === false
  if (!twitch && !steam) return ''
  const text = twitch && steam
    ? 'Verknüpf Twitch und Steam über unseren Discord, dann siehst du hier auch deine Twitch-Zeit und deine Matches.'
    : twitch ? 'Verknüpf deinen Twitch-Account über unseren Discord, dann siehst du hier auch deine Twitch-Zeit.' : 'Verknüpf deinen Steam-Account über unseren Discord, dann siehst du hier auch deine Matches.'
  return `<p class="r sub" style="--d:1150;text-align:center">${esc(text)}</p>${twitch ? `<div class="actions r" style="--d:1200;margin-top:3cqw"><a class="btn btn--ghost" href="${TWITCH_LINK_CHANNEL}" target="_blank" rel="noopener">Twitch im Discord verknüpfen</a></div>` : ''}`
}

function gate(html) {
  $('stage').innerHTML = `<div class="gate">${html}</div>`
}

const FIRST_YEAR = 2026
const AGENT_END_URL = 'https://deutsche-deadlock-community.de/agent-login'
const AGENT_UNAVAILABLE_RETRY_DELAYS_MS = [2000, 5000, 10000, 15000, 30000]
let wrappedRetryTimer = 0
let wrappedRetryAttempt = 0

function defaultYear() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', year: 'numeric', month: 'numeric' }).formatToParts(new Date())
  const part = (type) => Number(parts.find((p) => p.type === type)?.value)
  return part('month') >= 11 ? part('year') : part('year') - 1
}

async function readAgentRefusal(res) {
  const body = await res.json().catch(() => null)
  if (!body || typeof body.error !== 'string' || !body.error.startsWith('agent_')) return null
  const text = (typeof body.message === 'string' && body.message.trim()) || (typeof body.detail === 'string' && body.detail.trim())
  if (!text) return null
  return { status: res.status, code: body.error, message: text }
}

function agentRefusalGuidance(status) {
  if (status === 401) return 'Beende die Agenten-Sitzung zuerst, bevor du dich normal mit Discord anmeldest.'
  if (status === 403) return 'Du kannst auf der Website weiterlesen oder die Agenten-Sitzung beenden, um dich normal anzumelden.'
  if (status === 503) return 'Warte einen Moment und lade die Seite neu, oder beende die Agenten-Sitzung.'
  return 'Beende die Agenten-Sitzung oder versuche es später erneut.'
}

function repeatWrapped(url, year, apiBase) {
  const delay = AGENT_UNAVAILABLE_RETRY_DELAYS_MS[Math.min(wrappedRetryAttempt, AGENT_UNAVAILABLE_RETRY_DELAYS_MS.length - 1)]
  wrappedRetryAttempt += 1
  wrappedRetryTimer = setTimeout(() => loadWrapped(url, year, apiBase), delay)
}

async function loadWrapped(url, year, apiBase) {
  if (wrappedRetryTimer) {
    clearTimeout(wrappedRetryTimer)
    wrappedRetryTimer = 0
  }
  let temporary = true
  try {
    const res = await fetch(url, { credentials: 'include', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) })
    temporary = res.ok || res.status === 408 || res.status === 429 || res.status >= 500
    if (!res.ok) {
      const refusal = await readAgentRefusal(res)
      if (refusal) {
        const home = refusal.status === 401 ? '' : '<a class="btn btn--ghost" href="/">Zur Startseite</a>'
        gate(`<p class="title">Agenten-Sitzung</p><p class="lead" role="alert">${esc(refusal.message)}</p><p class="sub">${esc(agentRefusalGuidance(refusal.status))}</p><div class="actions" style="flex-wrap:wrap"><a class="btn" href="${AGENT_END_URL}">Agenten-Sitzung beenden</a>${home}</div>`)
        if (refusal.code === 'agent_session_unavailable') repeatWrapped(url, year, apiBase)
        return
      }
    }
    if (res.status === 401) {
      const login = `${apiBase}/api/auth/discord/login?next=${encodeURIComponent(location.pathname + location.search)}`
      gate(`<p class="poster" style="font-size:12cqw">Wrapped ${year}</p><p class="lead">Melde dich mit Discord an, um dein persönliches Jahr zu sehen. Twitch-Daten erscheinen, wenn du dein Twitch-Konto verknüpft hast.</p><a class="btn" href="${esc(login)}">Mit Discord anmelden</a>`)
      return
    }
    if (res.status === 404) {
      if (year < FIRST_YEAR) gate(`<p class="title">Kein Wrapped für ${year}</p><p class="lead">Wrapped gibt es erst ab ${FIRST_YEAR}.</p>`)
      else if (year > defaultYear()) gate(`<p class="title">Kein Wrapped für ${year}</p><p class="lead">Für dieses Jahr gibt es kein Wrapped. Jedes Jahr öffnet am 1. November.</p>`)
      else gate(`<p class="title">Noch kein Wrapped für dich</p><p class="lead">Für ${year} liegen zu wenig Aktivitätsdaten vor. Das sagt nichts über deinen Beitrag aus. Schön, dass du da bist.</p>`)
      return
    }
    if (!res.ok) throw new Error(String(res.status))
    const data = await res.json()
    temporary = false
    if (data.schema !== 2) throw new Error('schema')
    if (data.state === 'opted_out') { gate(`<p class="title">Kein Wrapped für dich</p><p class="lead">Du hast der Auswertung deiner Aktivität widersprochen. Deshalb zeigen wir dir hier keine Daten. Wenn du das ändern möchtest, melde dich beim Team.</p>`); return }
    $('stage').innerHTML = ''
    createPlayer(data, Number(data.year) || year)
  } catch {
    gate('<p class="title">Da ist was schiefgelaufen</p><p class="lead">Dein Wrapped konnte gerade nicht geladen werden. Versuch es gleich nochmal.</p><button class="btn" type="button" id="wrapped-reload">Erneut laden</button>')
    $('wrapped-reload').addEventListener('click', (event) => {
      event.currentTarget.disabled = true
      event.currentTarget.textContent = 'Wird geladen…'
      loadWrapped(url, year, apiBase)
    })
    if (temporary && wrappedRetryAttempt > 0) repeatWrapped(url, year, apiBase)
  }
}

async function boot() {
  const params = new URLSearchParams(location.search)
  const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content || ''
  const asked = Number(params.get('year'))
  const year = Number.isInteger(asked) && asked > 0 ? asked : defaultYear()
  const apiBase = meta('wrapped-api').replace(/\/$/, '')
  const local = params.get('data')
  let url
  if (local && /^\.{0,2}\/?[\w./-]+\.json$/.test(local) && !local.includes('//')) url = local
  else if (params.has('demo')) url = './demo.json'
  else url = asked === year ? `${apiBase}/api/wrapped/me?year=${year}` : `${apiBase}/api/wrapped/me`

  const inline = document.getElementById('wrapped-data')
  if (inline && !local && !params.has('demo')) {
    try {
      const data = JSON.parse(inline.textContent)
      if (data.schema === 2) { $('stage').innerHTML = ''; createPlayer(data, Number(data.year) || year); return }
    } catch {}
  }
  gate('<div class="loader"></div><p class="lead">Dein Jahr wird zusammengeschnitten …</p>')
  wrappedRetryAttempt = 0
  await loadWrapped(url, year, apiBase)
}

const fitFilm = () => document.documentElement.style.setProperty('--fw', String($('film').clientWidth / 100))
addEventListener('resize', fitFilm)
fitFilm()
boot()
