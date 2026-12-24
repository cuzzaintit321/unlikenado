const $ = id => document.getElementById(id)
let job, daily, request
const today = day(new Date())

function safeFmt(s) {
  try { return fmt(s) } catch { return '—' }
}

function safeDistance(a, b) {
  try { return distance(a, b) } catch { return NaN }
}

for (const [i, p] of presets.entries()) $('range').add(new Option(p.name, String(i)))
$('from').max = $('to').max = today
$('from').value = yesterday()
$('to').value = today
$('range').onchange = () => {
  const p = presets[$('range').value]
  if (p) { $('from').value = p.from; $('to').value = p.to }
}
for (const k of ['from', 'to']) $(k).oninput = () => { $('range').value = '' }

function render() {
  const j = job
  $('setup').hidden = !!resumable(j)
  $('controls').hidden = !resumable(j)
  $('pause').hidden = !live(j)
  $('resume').hidden = j?.state !== 'paused'
  $('focus').hidden = !resumable(j)
  $('when').textContent = isTimeString(daily?.time) ? daily.time : 'Off'
  $('enable').textContent = daily ? 'Update' : 'Enable'
  $('disable').hidden = !daily
  if (!j) return
  $('badge').textContent = typeof j.state === 'string' && j.state ? j.state : 'Ready'
  $('heading').textContent = safeFmt(j.from) + ' – ' + safeFmt(j.to)
  $('note').textContent = typeof j.note === 'string' ? j.note : ''
  const batches = Number.isFinite(j.batches) && j.batches >= 0 ? j.batches : 0
  const count = Number.isFinite(j.count) && j.count >= 0 ? j.count : 0
  $('batches').textContent = batches.toLocaleString()
  $('count').textContent = count.toLocaleString() + (j.unknown ? '+' : '')
  const rawDays = safeDistance(j.from, j.to) + 1
  const days = Number.isFinite(rawDays) && rawDays > 0 ? rawDays : 0
  const rawUsed = j.date ? safeDistance(j.date, j.to) : 0
  const used = Number.isFinite(rawUsed) ? Math.max(0, rawUsed) : 0
  const rawPercent = j.state === 'done'
    ? 100
    : days > 0 ? Math.floor(100 * used / days) : 0
  const percent = Number.isFinite(rawPercent) ? Math.min(100, Math.max(0, rawPercent)) : 0
  $('progress').value = percent
  $('track').textContent = j.date && isDateString(j.date)
    ? percent + '% of date range · Last seen ' + safeFmt(j.date)
    : 'Waiting for the first reaction'
  const elapsed = Number.isFinite(j.elapsed) && j.elapsed >= 0 ? j.elapsed : 0
  const activeMs = live(j) && Number.isFinite(j.started) ? Math.max(0, Date.now() - j.started) : 0
  const minutes = (elapsed + activeMs) / 60000
  const rawAdvanced = j.firstDate && j.date ? safeDistance(j.date, j.firstDate) : 0
  const advanced = Number.isFinite(rawAdvanced) ? rawAdvanced : 0
  const eta = days > 0 && advanced > 0 ? minutes * Math.max(0, days - used) / advanced : NaN
  $('eta').textContent = live(j) && advanced > 0 && batches >= 2 && Number.isFinite(eta) && eta >= 0
    ? (eta >= 60 ? (eta / 60).toFixed(1) + 'h' : Math.ceil(eta) + 'm')
    : '—'
}

async function load() {
  const data = await chrome.storage.local.get(['job', 'daily', 'history'])
  job = data.job
  daily = data.daily
  $('history').replaceChildren()
  const entries = Array.isArray(data.history) ? data.history : []
  for (const h of entries) {
    if (!h || typeof h !== 'object') continue
    const line = document.createElement('p')
    const batches = Number.isFinite(h.batches) && h.batches >= 0 ? h.batches : 0
    const count = Number.isFinite(h.count) && h.count >= 0 ? h.count : 0
    const when = Number.isFinite(h.at) ? new Date(h.at).toLocaleString() : '—'
    const state = typeof h.state === 'string' ? h.state : 'unknown'
    line.textContent = safeFmt(h.from) + ' – ' + safeFmt(h.to) + ' · ' + state + ' · ' + batches + ' batches · ' + count + ' submitted · ' + when
    $('history').append(line)
  }
  if (!entries.length) $('history').textContent = 'No completed runs yet.'
  render()
}

async function send(m) {
  $('error').textContent = ''
  try {
    const r = await chrome.runtime.sendMessage(m)
    if (r?.error) throw Error(r.error)
    await load()
  } catch (e) {
    $('error').textContent = e?.message || 'Unexpected error.'
  }
}

async function review(type) {
  $('error').textContent = ''
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true })
  const tab = Array.isArray(tabs) ? tabs[0] : undefined
  const base = tab?.url ? profile(tab.url) : ''
  if (!base && type !== 'resume') {
    $('error').textContent = 'Open Facebook → Activity Log → Likes and reactions, then reopen this panel.'
    return
  }
  if (type === 'resume' && !job?.base) {
    $('error').textContent = 'No saved job found to resume.'
    return
  }
  const from = $('from').value
  const to = $('to').value
  const time = $('time').value
  if (type === 'start' && (!isDateString(from) || !isDateString(to) || from > to || to > today)) {
    $('error').textContent = 'Choose a valid range ending today or earlier.'
    return
  }
  if (type === 'daily' && !isTimeString(time)) {
    $('error').textContent = 'Choose a valid daily cleanup time.'
    return
  }
  const targetBase = type === 'resume' ? job.base : base
  request = { type, url: targetBase + '?category_key=LIKEDPOSTS', from, to, time, reviewed: type === 'resume' }
  $('title').textContent = type === 'daily'
    ? 'Enable daily removal?'
    : type === 'resume'
      ? 'Resume in a fresh tab?'
      : 'Remove likes and reactions?'
  const profileLabel = String(targetBase).split('/')[3] || targetBase
  $('summary').textContent = profileLabel + '\n' +
    (type === 'daily'
      ? 'Every day at ' + time + ' for the previous calendar day.'
      : type === 'resume'
        ? safeFmt(job.from) + ' – ' + safeFmt(job.to) + '\nReview the last batch first. This allows a retry.'
        : safeFmt(from) + ' – ' + safeFmt(to)) + '\n\nFacebook says removal cannot be undone.'
  $('dialog').showModal()
}

$('review').onclick = () => review('start')
$('enable').onclick = () => review('daily')
$('disable').onclick = () => send({ type: 'daily', time: '' })
$('resume').onclick = () => review('resume')
$('cancel').onclick = () => { request = null; $('dialog').close() }
$('accept').onclick = () => {
  const pending = request
  request = null
  $('dialog').close()
  if (pending) send(pending)
}
for (const type of ['stop', 'pause', 'focus']) $(type).onclick = () => send({ type })
chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local') load() })
load().then(() => { if (isTimeString(daily?.time)) $('time').value = daily.time })
  .catch(e => { $('error').textContent = e?.message || 'Could not load extension state.' })
setInterval(render, 3000)
