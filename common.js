// Facebook's date pickers use local noon for calendar dates.
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const FACEBOOK_ORIGINS = new Set(['https://www.facebook.com', 'https://facebook.com'])
const PROFILE_URL_RE = /^https:\/\/((?:www\.)?facebook\.com)(\/[^?#]*)(?:\?[^#]*)?$/i
const PROFILE_PATH_RE = /^\/([\w-]+(?:\.[\w-]+)*)\/allactivity\/?$/

function isValidDateObj(d) {
  return Object.prototype.toString.call(d) === '[object Date]' && !Number.isNaN(d.getTime())
}

function day(d) {
  if (!isValidDateObj(d)) throw Error('Invalid Date object.')
  return [
    String(d.getFullYear()).padStart(4, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0')
  ].join('-')
}

function isDateString(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false
  const [y, m, d] = s.split('-').map(Number)
  const localNoon = new Date(s + 'T12:00:00')
  return isValidDateObj(localNoon) &&
    localNoon.getFullYear() === y &&
    localNoon.getMonth() === m - 1 &&
    localNoon.getDate() === d
}

function noon(s) {
  if (!isDateString(s)) throw Error('Invalid calendar date.')
  return new Date(s + 'T12:00:00')
}

function fmt(s) {
  return noon(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

function distance(a, b) {
  const da = noon(a)
  const db = noon(b)
  const ua = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())
  const ub = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate())
  return Math.round((ub - ua) / 86400000)
}

function isTimeString(s) {
  return typeof s === 'string' && TIME_RE.test(s)
}

function profile(raw) {
  if (typeof raw !== 'string' || !raw || /[\u0000-\u001f\u007f\s#\\]/.test(raw)) return ''
  const parts = raw.match(PROFILE_URL_RE)
  if (!parts) return ''
  const rawPath = parts[2]
  if (rawPath.includes('..') || rawPath.includes('%') || rawPath.includes('//')) return ''
  const pathMatch = rawPath.match(PROFILE_PATH_RE)
  if (!pathMatch) return ''
  try {
    const u = new URL(raw)
    if (!FACEBOOK_ORIGINS.has(u.origin) || u.username || u.password || u.port || u.hash) return ''
    if (u.pathname !== rawPath) return ''
    const cats = u.searchParams.getAll('category_key')
    if (cats.length !== 1 || cats[0] !== 'LIKEDPOSTS') return ''
    return u.origin + '/' + pathMatch[1] + '/allactivity'
  } catch {
    return ''
  }
}

function target(j) {
  if (!j || typeof j !== 'object') throw Error('Invalid job.')
  if (typeof j.base !== 'string') throw Error('Invalid Facebook profile URL.')
  const base = profile(j.base + '?category_key=LIKEDPOSTS')
  if (!base || base !== j.base) throw Error('Invalid Facebook profile URL.')
  const start = noon(j.from)
  const end = noon(j.to)
  if (j.from > j.to) throw Error('Invalid date range.')
  const u = new URL(base)
  u.searchParams.set('category_key', 'LIKEDPOSTS')
  u.searchParams.set('start_date', String(start.getTime() / 1000))
  u.searchParams.set('end_date', String(end.getTime() / 1000))
  return u.href
}

function matches(j, raw) {
  try {
    if (!j || typeof j !== 'object' || profile(raw) !== j.base) return false
    const q = new URL(raw).searchParams
    return [...new URL(target(j)).searchParams].every(([k, v]) => q.getAll(k).length === 1 && q.get(k) === v)
  } catch {
    return false
  }
}

function yesterday(now = new Date()) {
  if (!isValidDateObj(now)) throw Error('Invalid Date object.')
  return day(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12))
}

function nextRun(time, now = new Date()) {
  if (!isTimeString(time)) throw Error('Invalid time format.')
  if (!isValidDateObj(now)) throw Error('Invalid Date object.')
  const [h, m] = time.split(':').map(Number)
  const when = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, m)
  if (when <= now) when.setDate(when.getDate() + 1)
  return when.getTime()
}

const live = j => Boolean(j && typeof j === 'object' && ['running', 'auth'].includes(j.state))
const resumable = j => live(j) || j?.state === 'paused'
