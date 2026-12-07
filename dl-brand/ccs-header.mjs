const root = document.documentElement;
const account = document.querySelector('[data-ccs-account]');
const next = document.body.dataset.ccsNext || '';
const loginHref = '/community-clips/login' + (next ? '?next=' + encodeURIComponent(next) : '');
const guardKey = 'ccs-login-redirect-at';

const discordIcon = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M19.6 5.6A16.6 16.6 0 0 0 15.5 4.3l-.5 1a15.3 15.3 0 0 0-6 0l-.5-1a16.5 16.5 0 0 0-4.1 1.3C1.8 9.5 1.1 13.3 1.4 17a16.7 16.7 0 0 0 5 2.5l1.1-1.7c-.6-.2-1.2-.5-1.7-.9l.4-.3a11.9 11.9 0 0 0 10.2 0l.4.3c-.5.4-1.1.7-1.7.9l1.1 1.7a16.6 16.6 0 0 0 5-2.5c.4-4.3-.7-8-3-11.4ZM8.5 14.8c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Zm7 0c-1 0-1.8-.9-1.8-2s.8-2 1.8-2 1.8.9 1.8 2-.8 2-1.8 2Z"/></svg>';

function avatarUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'cdn.discordapp.com' ? url.href : null;
  } catch {
    return null;
  }
}

function avatar(name, src) {
  if (src) {
    const img = document.createElement('img');
    img.className = 'ccs-avatar';
    img.src = src;
    img.alt = '';
    img.width = 30;
    img.height = 30;
    img.referrerPolicy = 'no-referrer';
    return img;
  }
  const span = document.createElement('span');
  span.className = 'ccs-avatar';
  span.setAttribute('aria-hidden', 'true');
  span.textContent = (name.trim()[0] || '?').toUpperCase();
  return span;
}

function loggedOut() {
  root.dataset.ccsAuth = 'out';
  if (!account) return;
  const link = document.createElement('a');
  link.className = 'ccs-btn ccs-btn--discord';
  link.href = loginHref;
  link.innerHTML = discordIcon;
  link.append('Mit Discord anmelden');
  account.replaceChildren(link);
  account.dataset.state = 'out';
}

function loggedIn(value) {
  root.dataset.ccsAuth = 'in';
  const user = value && typeof value.user === 'object' && value.user ? value.user : {};
  const name = typeof user.name === 'string' && user.name.trim() ? user.name.trim().slice(0, 64) : 'Angemeldet';
  const studio = value?.studio === true;
  root.dataset.ccsTeam = studio ? 'yes' : 'no';
  for (const el of document.body.querySelectorAll('[data-ccs-studio]')) el.hidden = !studio;
  for (const el of document.body.querySelectorAll('[data-ccs-guest]')) el.hidden = true;
  if (!account) return;
  const who = document.createElement('span');
  who.className = 'ccs-user';
  const label = document.createElement('span');
  label.textContent = name;
  who.append(avatar(name, avatarUrl(user.avatar_url)), label);
  const items = [];
  if (studio) {
    const team = document.createElement('a');
    team.className = 'ccs-team-link';
    team.href = '/community-clips/studio/';
    team.textContent = 'Redaktion';
    items.push(team);
  }
  items.push(who);
  account.replaceChildren(...items);
  account.dataset.state = 'in';
}

function unknown() {
  root.dataset.ccsAuth = 'unknown';
  if (!account) return;
  account.replaceChildren();
  account.dataset.state = 'unknown';
}

function mayRedirect() {
  try {
    const last = Number(sessionStorage.getItem(guardKey) || 0);
    if (Date.now() - last < 60000) return false;
    sessionStorage.setItem(guardKey, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

async function load() {
  let res;
  try {
    res = await fetch('/community-clips/session', {credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: {Accept: 'application/json'}});
  } catch {
    unknown();
    return;
  }
  if (res.status === 401) {
    loggedOut();
    if (document.body.dataset.ccsRequireLogin === 'true' && next && mayRedirect()) location.replace(loginHref);
    return;
  }
  if (!res.ok) {
    unknown();
    return;
  }
  try {
    sessionStorage.removeItem(guardKey);
  } catch {}
  loggedIn(await res.json().catch(() => null));
}

void load();
