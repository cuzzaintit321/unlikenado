// Runs in an isolated world. Only the tab assigned by the service worker may act.
;(async () => {
  const j = await chrome.runtime.sendMessage({ type: 'hello' })
  if (!j?.run || !matches(j, location.href)) return
  const sleep=ms=>new Promise(r=>setTimeout(r,ms))
  const cancelled = Symbol()
  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]
  const DATE_LABEL_RE = /^(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})$/
  async function send(type, fields = {}) {
    const ok = await chrome.runtime.sendMessage({ type, run: j.run, ...fields })
    if (ok !== true) throw cancelled
  }
  const shown = e => e.getClientRects().length && (typeof e.checkVisibility !== 'function' || e.checkVisibility())
  const visible = (d, q) => [...d.querySelectorAll(q)].filter(shown)
  const buttons = 'button,[role=button]'
  const enabled = e => !e.closest(':disabled,[aria-disabled=true]')
  const text = e => e.innerText.trim().replace(/\s+/g, ' ')
  const find = (d, label) => visible(d, buttons + ',span,label').find(e => text(e) === label && enabled(e))
  const popups = () => visible(document, '[role=dialog],[role=alertdialog]')
  const bodyText = () => document.body?.innerText || ''
  const password = () => visible(document, 'input[type=password]').length ||
    popups().some(e => /re-enter your password/i.test(e.innerText))
  const normalized = s => s.replace(/[\s\u200e\u200f]+/g, ' ').trim()
  const datesOk = () => {
    const body = normalized(bodyText())
    return [j.from, j.to].every(d => body.includes(fmt(d)))
  }
  function parseFacebookDate(label) {
    const m = label.match(DATE_LABEL_RE)
    if (!m) return ''
    const parsed = new Date(label + ' 12:00:00')
    if (Number.isNaN(parsed.getTime()) ||
        MONTHS[parsed.getMonth()] !== m[1] ||
        parsed.getDate() !== Number(m[2]) ||
        parsed.getFullYear() !== Number(m[3])) {
      throw Error('Could not parse the Facebook activity date.')
    }
    return day(parsed)
  }
  function guard() {
    if (!matches(j, location.href)) throw Error('Profile or filter changed.')
    if (visible(document, '[role=alert],[role=dialog],[role=alertdialog]').some(e =>
      /temporarily blocked|try again later|we limit how often|something went wrong|too fast|couldn.t remove/i.test(e.innerText))) {
      throw Error('Facebook reported a restriction or an error. Review the tab.')
    }
  }
  async function wait(fn, seconds, reason) {
    let end = Date.now() + seconds * 1000, pause = false
    for (;;) {
      guard()
      if (password()) {
        await send(pause ? 'check' : 'auth')
        pause = true
        await sleep(2000)
        continue
      }
      if (pause) {
        await send('back', { note: 'Rechecking after verification' })
        pause = false
        end = Date.now() + seconds * 1000
        await sleep(1500)
        continue
      }
      await send('check')
      const value = fn()
      if (value) return value
      if (Date.now() >= end) {
        if (reason) throw Error(reason)
        return null
      }
      await sleep(650)
    }
  }
  // Find the smallest toolbar containing All and the bulk Remove control.
  function bar() {
    for (const item of visible(document, 'label,span,[role=checkbox]').filter(e => text(e) === 'All')) {
      let root = item.parentElement
      for (let i = 0; i < 12 && root && root !== document.body; i++, root = root.parentElement) {
        if (root.innerText.length > 240) break
        if (visible(root, buttons + ',span').some(b => text(b) === 'Remove')) {
          return { root, all: item, remove: find(root, 'Remove'), clear: find(root, 'Deselect') }
        }
      }
    }
  }
  const idle = () => {
    if (popups().length) return false
    const b = bar()
    return b && !b.clear && !b.remove && b
  }
  function inspect() {
    if (!datesOk() || popups().length) return null
    const body = bodyText()
    const b = idle()
    const view = find(document, 'View')
    if (!view && /^Nothing to show$/im.test(body) &&
        !visible(document, '[role=progressbar],[aria-busy=true]').length) return 'empty'
    if (!b || !view) return null
    const lines = body.split('\n').map(normalized).filter(Boolean)
    const idx = lines.findIndex(s => DATE_LABEL_RE.test(s))
    if (idx < 0) return null
    const date = parseFacebookDate(lines[idx])
    if (!date || date < j.from || date > j.to) throw Error('Activity is outside the selected dates.')
    const rows = lines.slice(idx + 1)
    const time = rows.findIndex(t => /^\d{1,2}:\d\d\s*(AM|PM)$/i.test(t))
    if (time < 1 || !/\b(reacted to|likes|liked)\b/i.test(rows.slice(0, time).join(' '))) return null
    return { date, first: [date, rows.slice(0, time).join(' ').slice(0, 160), rows[time]].join('|') }
  }
  async function click(el, dialog = false) {
    await send('check')
    guard()
    if (!datesOk() || password() || !el?.isConnected || !shown(el) || !enabled(el) ||
        (dialog ? !confirmation()?.contains(el) : popups().length)) {
      throw Error('The page changed. Review the selection.')
    }
    el.click()
  }
  function confirmation() {
    const p = popups()
    return p.length === 1 && p[0].innerText.includes('Remove Interaction?') ? p[0] : null
  }
  try {
    await sleep(2400)
    let row = await wait(inspect, 55, 'Check English date labels, reactions or empty list.')
    if (row === 'empty') {
      await sleep(7000)
      row = await wait(inspect, 40, 'List is still loading.')
      if (row === 'empty') return await send('done')
    }
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.first))
    const key = Array.from(new Uint8Array(hash)).join('-')
    if (key === j.previous || key === j.pending) throw Error('First reaction unchanged. Check the last batch before resuming.')
    if (j.pending) throw Error('Interrupted submission. Check the Activity Log.')
    await send('status', { date: row.date, note: 'Selecting loaded reactions' })
    if (inspect()?.first !== row.first) throw Error('List changed during selection.')
    await click(idle()?.all)
    const selected = await wait(() => {
      const b = bar()
      return !popups().length && b?.clear && b.remove && b
    }, 20, 'Selection was not confirmed.')
    const rawCount = Number(text(selected.root).match(/\d{1,5}/)?.[0])
    const count = Number.isSafeInteger(rawCount) && rawCount > 0 && rawCount <= 10000 ? rawCount : 0
    await click(selected.remove)
    const remove = await wait(() => {
      const p = confirmation()
      return p && find(p, 'Remove')
    }, 25, 'Expected the Remove Interaction confirmation.')
    await send('reserve', { key })
    await click(remove, true)
    await send('submitted', { count, note: 'Waiting for Facebook to finish' })
    const finished = await wait(idle,90)
    if (finished) await sleep(8000)
    await wait(() => !popups().length, 15, 'Check the open Facebook dialog.')
    await send('status', { note: finished ? 'Refreshing Activity Log' : 'Timeout. Refreshing to check progress' })
    guard()
    if (!password() && !popups().length) location.reload()
    else throw Error('Check the open Facebook prompt.')
  } catch (e) {
    if (e !== cancelled) await send('pause', { note: e?.message || 'Activity tab paused. Review the tab.' }).catch(() => {})
  }
})().catch(console.warn)
