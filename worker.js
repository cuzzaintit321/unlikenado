importScripts('common.js')
const db = chrome.storage.local
const MAX_BATCH_COUNT = 10000
const MAX_NOTE_LENGTH = 300
const MAX_KEY_LENGTH = 256
const CONTENT_TYPES = new Set([
  'hello', 'pause', 'done', 'auth', 'back', 'reserve', 'submitted', 'check', 'status'
])
const PANEL_TYPES = new Set(['start', 'pause', 'resume', 'stop', 'daily', 'focus'])

const read = async () => (await db.get('job')).job

function nonNegInt(value) {
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function isAuthorizedSender(s) {
  if (!s || typeof s !== 'object') return false
  const expectedId = chrome.runtime?.id
  if (expectedId ? s.id !== expectedId : s.id !== undefined) return false
  return typeof s.url === 'string' && s.url.length > 0
}

async function save(j) {
  await db.set({ job: j })
  await chrome.action.setBadgeText({ text: ({ running: 'ON', auth: '!', paused: 'II' })[j.state] || '' })
  await chrome.action.setBadgeBackgroundColor({ color: j.state === 'running' ? '#097b65' : '#af4c31' })
}

async function notify(message) {
  try {
    await chrome.notifications.create('status', {
      type: 'basic',
      iconUrl: 'icon.png',
      title: 'UnlikeNado',
      message: typeof message === 'string' && message ? message : 'Check UnlikeNado.'
    })
  } catch (e) {
    console.warn(e)
  }
}

async function finish(j, state, note) {
  const safeNote = typeof note === 'string' && note.trim()
    ? note.trim().slice(0, MAX_NOTE_LENGTH)
    : 'Review the Activity tab.'
  const elapsedBase = Number.isFinite(j.elapsed) && j.elapsed >= 0 ? j.elapsed : 0
  if (live(j)) {
    const now = Date.now()
    const seen = Number.isFinite(j.seen) ? j.seen : now
    const started = Number.isFinite(j.started) ? j.started : now
    const delta = Math.max(0, Math.min(now, seen + 15000) - started)
    j.elapsed = elapsedBase + (Number.isFinite(delta) ? delta : 0)
  } else {
    j.elapsed = elapsedBase
  }
  j.batches = nonNegInt(j.batches)
  j.count = nonNegInt(j.count)
  j.unknown = nonNegInt(j.unknown)
  j.state = state
  j.note = safeNote
  if (state === 'stopped' || state === 'done') {
    const { history = [] } = await db.get('history')
    const prev = Array.isArray(history) ? history : []
    await db.set({
      history: [
        { at: Date.now(), from: j.from, to: j.to, batches: j.batches, count: j.count, state },
        ...prev
      ].slice(0, 30)
    })
  }
  await save(j)
  if (state !== 'stopped') await notify(safeNote + ' · ' + j.batches + ' batches submitted')
}

async function launch(j) {
  const url = target(j)
  // Create a new tab before navigation so the content script can identify its owner.
  const tab = await chrome.tabs.create({ url: 'about:blank', active: !j.daily })
  if (!tab || typeof tab.id !== 'number') throw Error('Could not open Activity tab.')
  const now = Date.now()
  j.tab = tab.id
  j.run = crypto.randomUUID()
  j.state = 'running'
  j.note = 'Opening Activity Log'
  j.seen = now
  j.started = now
  await save(j)
  try {
    await chrome.storage.session.set({ run: j.run })
    await chrome.tabs.update(tab.id, { url })
  } catch (e) {
    try { await chrome.tabs.remove?.(tab.id) } catch {}
    try { await chrome.storage.session.remove?.('run') } catch {}
    await finish(j, 'paused', 'Could not open Activity tab. Resume to try again.')
    throw e
  }
}

function fresh(base, from, to, daily = false) {
  if (typeof base !== 'string' || typeof from !== 'string' || typeof to !== 'string' ||
      profile(base + '?category_key=LIKEDPOSTS') !== base ||
      !isDateString(from) || !isDateString(to) ||
      from > to || to > day(new Date())) {
    throw Error('Check the dates and open Likes and reactions.')
  }
  return { base, from, to, daily: Boolean(daily), batches: 0, count: 0, unknown: 0, elapsed: 0 }
}

async function schedule(time) {
  await chrome.alarms.clear('daily')
  if (time && isTimeString(time)) {
    await chrome.alarms.create('daily', { when: nextRun(time) })
  }
}

async function handle(m, s) {
  if (!m || typeof m !== 'object' || Array.isArray(m) || typeof m.type !== 'string') return false
  if (!isAuthorizedSender(s)) return false
  const extBase = chrome.runtime.getURL('')
  if (typeof extBase !== 'string' || !extBase) return false
  const j = await read()

  if (s.tab && !s.url.startsWith(extBase)) {
    if (!CONTENT_TYPES.has(m.type)) return false
    if (!live(j) || s.tab.id !== j.tab || s.frameId !== 0 ||
        (await chrome.storage.session.get('run')).run !== j.run) return false
    if (m.type !== 'hello' && (typeof m.run !== 'string' || m.run !== j.run)) return false
    if (m.note !== undefined && typeof m.note !== 'string') return false
    if (m.date !== undefined && (typeof m.date !== 'string' || !isDateString(m.date))) return false
    if (!matches(j, s.url)) return finish(j, 'paused', 'Profile or date filter changed. Review the tab.')
    j.seen = Date.now()
    if (m.type === 'hello') {
      if (typeof s.documentId !== 'string' || !s.documentId) return false
      j.doc = s.documentId
      j.note = 'Checking date filters'
      await save(j)
      return j
    }
    if (typeof j.doc !== 'string' || j.doc !== s.documentId) return false
    if (m.type === 'pause') return finish(j, 'paused', m.note || 'Paused. Review the tab.')
    if (m.type === 'done') return finish(j, 'done', 'No reactions shown after two checks.')
    if (m.type === 'auth' && j.state !== 'auth') {
      j.state = 'auth'
      j.note = 'Confirm your identity in Facebook'
      await notify(j.note)
    }
    if (m.type === 'back') j.state = 'running'
    if (m.type === 'reserve') {
      if (typeof m.key !== 'string' || !m.key || m.key.length > MAX_KEY_LENGTH) return false
      if (j.pending) return finish(j, 'paused', 'Previous batch still pending.')
      j.pending = m.key
    }
    if (m.type === 'submitted') {
      if (!j.pending) return false
      if (m.count !== undefined &&
          (!Number.isSafeInteger(m.count) || m.count < 0 || m.count > MAX_BATCH_COUNT)) {
        return false
      }
      j.previous = j.pending
      delete j.pending
      j.batches = nonNegInt(j.batches) + 1
      if (m.count) j.count = nonNegInt(j.count) + m.count
      else j.unknown = nonNegInt(j.unknown) + 1
    }
    if (m.date && m.date >= j.from && m.date <= j.to) {
      j.date = m.date
      j.firstDate ||= m.date
    }
    if (m.note) j.note = m.note.slice(0, MAX_NOTE_LENGTH)
    if (m.type !== 'check' || !Number.isFinite(j.pulse) || j.seen - j.pulse > 15000) {
      j.pulse = j.seen
      await save(j)
    }
    return true
  }

  if (!s.url.startsWith(extBase)) return false
  if (!PANEL_TYPES.has(m.type)) return false
  if (m.type === 'start' && !resumable(j)) {
    if (typeof m.url !== 'string' || typeof m.from !== 'string' || typeof m.to !== 'string') {
      throw Error('Check the dates and open Likes and reactions.')
    }
    await launch(fresh(profile(m.url), m.from, m.to))
  } else if (m.type === 'pause' && live(j)) {
    await finish(j, 'paused', 'Paused. Check the last batch before resuming.')
  } else if (m.type === 'resume' && j?.state === 'paused') {
    if (j.pending) { j.previous = j.pending; delete j.pending }
    if (m.reviewed === true) delete j.previous
    await launch(j)
  } else if (m.type === 'stop' && resumable(j)) {
    await finish(j, 'stopped', 'Stopped. Submitted changes cannot be undone.')
  } else if (m.type === 'daily') {
    if (typeof m.time !== 'string') throw Error('Open Likes and reactions and select a time.')
    if (m.time) {
      if (typeof m.url !== 'string' || !isTimeString(m.time)) {
        throw Error('Open Likes and reactions and select a time.')
      }
      const base = profile(m.url)
      if (!base) throw Error('Open Likes and reactions and select a time.')
      await db.set({ daily: { base, time: m.time } })
      await schedule(m.time)
    } else {
      await db.set({ daily: null })
      await schedule('')
    }
  } else if (m.type === 'focus' && j?.tab) {
    try {
      const t = await chrome.tabs.update(j.tab, { active: true })
      if (t?.windowId !== undefined) await chrome.windows.update(t.windowId, { focused: true })
    } catch {
      throw Error('Activity tab is no longer open. Use Resume to open a fresh tab.')
    }
  }
  return true
}

// Serialize state transitions across the popup, worker tab and alarms.
let queue = Promise.resolve()
function serial(fn) {
  const result = queue.then(fn)
  queue = result.catch(console.error)
  return result
}

chrome.runtime.onMessage.addListener((m, s, reply) => {
  serial(() => handle(m, s)).then(
    v => reply(v ?? false),
    e => reply({ error: e?.message || 'Unexpected error.' })
  )
  return true
})

chrome.tabs.onRemoved.addListener(id => serial(async () => {
  const j = await read()
  if (live(j) && j.tab === id) await finish(j, 'paused', 'Activity tab closed. Resume to open a fresh tab.')
}))

chrome.notifications.onClicked.addListener(() => serial(async () => {
  const j = await read()
  if (j?.tab && resumable(j)) {
    try { await chrome.tabs.update(j.tab, { active: true }) } catch {}
  }
}))

async function setup() {
  const { daily, job } = await db.get(['daily', 'job'])
  if (live(job) && (await chrome.storage.session.get('run')).run !== job.run) {
    await finish(job, 'paused', 'Saved after browser restart. Review and resume.')
  }
  await schedule(daily?.time)
  await chrome.alarms.create('watch', { periodInMinutes: 1 })
}

chrome.runtime.onStartup.addListener(() => serial(setup))
chrome.runtime.onInstalled.addListener(() => serial(setup))

chrome.alarms.onAlarm.addListener(a => serial(async () => {
  const { daily, job } = await db.get(['daily', 'job'])
  if (a?.name === 'watch') {
    if (live(job)) {
      const seen = Number.isFinite(job.seen) ? job.seen : 0
      if (Date.now() - seen > 300000) {
        await finish(job, 'paused', 'Activity tab stopped responding. Check Facebook.')
      }
    }
    return
  }
  if (!daily || a?.name !== 'daily' || !isTimeString(daily.time) ||
      typeof daily.base !== 'string' || profile(daily.base + '?category_key=LIKEDPOSTS') !== daily.base) {
    return
  }
  await schedule(daily.time)
  if (resumable(job)) return notify('Daily cleanup skipped while a job is active or paused.')
  const date = yesterday()
  const { lastDaily } = await db.get('lastDaily')
  if (lastDaily === date) return
  await db.set({ lastDaily: date })
  await launch(fresh(daily.base, date, date, true))
}))
