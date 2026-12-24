const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8')

function loadCommon() {
  return vm.runInNewContext(
    read('common.js') +
      ';({day,noon,fmt,distance,profile,target,matches,yesterday,nextRun,live,resumable,isDateString,isTimeString})',
    { URL, Date }
  )
}

function createWorkerHarness(options = {}) {
  const localStore = structuredClone(options.local || {})
  const sessionStore = structuredClone(options.session || {})
  const listeners = {
    onMessage: null,
    onRemoved: null,
    onClicked: null,
    onStartup: null,
    onInstalled: null,
    onAlarm: null
  }
  const calls = {
    createdTabs: [],
    updatedTabs: [],
    removedTabs: [],
    focusedWindows: [],
    notifications: [],
    clearedAlarms: [],
    createdAlarms: [],
    badgeText: [],
    badgeColor: []
  }
  let nextTabId = 100
  let uuidSeq = 1
  const runtimeId = options.runtimeId === undefined ? 'ext-test-id' : options.runtimeId
  const extOrigin = `chrome-extension://${runtimeId || 'demo'}/`

  const chrome = {
    runtime: {
      ...(runtimeId ? { id: runtimeId } : {}),
      getURL: p => extOrigin + (p || ''),
      onMessage: { addListener: fn => { listeners.onMessage = fn } },
      onStartup: { addListener: fn => { listeners.onStartup = fn } },
      onInstalled: { addListener: fn => { listeners.onInstalled = fn } }
    },
    storage: {
      local: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: structuredClone(localStore[keys]) }
          if (Array.isArray(keys)) {
            const out = {}
            for (const k of keys) out[k] = structuredClone(localStore[k])
            return out
          }
          return structuredClone(localStore)
        },
        set: async obj => {
          Object.assign(localStore, structuredClone(obj))
        }
      },
      session: {
        get: async keys => {
          if (typeof keys === 'string') return { [keys]: structuredClone(sessionStore[keys]) }
          return structuredClone(sessionStore)
        },
        set: async obj => {
          if (options.failSessionSet) throw Error('Session storage failure')
          Object.assign(sessionStore, structuredClone(obj))
        },
        remove: async key => {
          delete sessionStore[key]
        }
      }
    },
    action: {
      setBadgeText: async v => { calls.badgeText.push(v) },
      setBadgeBackgroundColor: async v => { calls.badgeColor.push(v) }
    },
    notifications: {
      create: async (id, opts) => { calls.notifications.push({ id, opts }) },
      onClicked: { addListener: fn => { listeners.onClicked = fn } }
    },
    alarms: {
      clear: async name => { calls.clearedAlarms.push(name) },
      create: async (name, info) => { calls.createdAlarms.push({ name, info }) },
      onAlarm: { addListener: fn => { listeners.onAlarm = fn } }
    },
    tabs: {
      create: async opts => {
        const tab = { id: nextTabId++, ...opts }
        calls.createdTabs.push(tab)
        return tab
      },
      update: async (id, opts) => {
        calls.updatedTabs.push({ id, opts })
        if (options.failTabUpdate) throw Error('Tab update failed')
        return { id, windowId: 77, ...opts }
      },
      remove: async id => {
        calls.removedTabs.push(id)
      },
      onRemoved: { addListener: fn => { listeners.onRemoved = fn } }
    },
    windows: {
      update: async (id, opts) => { calls.focusedWindows.push({ id, opts }) }
    }
  }

  const sandbox = {
    chrome,
    URL,
    Date,
    console: { warn: () => {}, error: () => {}, log: () => {} },
    crypto: { randomUUID: () => `run-uuid-${uuidSeq++}` },
    importScripts: file => {
      vm.runInContext(read(file), context)
    }
  }
  const context = vm.createContext(sandbox)
  vm.runInContext(read('worker.js'), context)

  const sendMessage = (msg, sender) => new Promise(resolve => {
    listeners.onMessage(msg, sender, resolve)
  })
  const panelSender = (overrides = {}) => ({
    ...(runtimeId ? { id: runtimeId } : {}),
    url: extOrigin + 'panel.html',
    ...overrides
  })
  const contentSender = (tabId, url, overrides = {}) => ({
    ...(runtimeId ? { id: runtimeId } : {}),
    tab: { id: tabId },
    frameId: 0,
    documentId: 'doc-1',
    url,
    ...overrides
  })

  return {
    localStore,
    sessionStore,
    listeners,
    calls,
    extOrigin,
    sendMessage,
    panelSender,
    contentSender,
    context
  }
}

test('manifest.json enforces MV3, strict CSP, minimal permissions, and valid files', () => {
  const manifest = JSON.parse(read('manifest.json'))
  assert.equal(manifest.manifest_version, 3)
  assert.deepEqual(manifest.permissions, ['storage', 'alarms', 'notifications', 'activeTab'])
  assert.equal(
    manifest.content_security_policy?.extension_pages,
    "script-src 'self'; object-src 'none';"
  )
  assert.equal(manifest.host_permissions, undefined)
  assert.equal(manifest.externally_connectable, undefined)
  assert.equal(manifest.web_accessible_resources, undefined)
  assert.ok(fs.existsSync(path.join(ROOT, manifest.icons['128'])))
  assert.ok(fs.existsSync(path.join(ROOT, manifest.action.default_popup)))
  assert.ok(fs.existsSync(path.join(ROOT, manifest.background.service_worker)))
  for (const cs of manifest.content_scripts) {
    for (const jsFile of cs.js) assert.ok(fs.existsSync(path.join(ROOT, jsFile)))
  }
  assert.equal(fs.existsSync(path.join(ROOT, 'node_modules')), false)
})

test('common.js profile() rejects path traversal, encoded segments, ports, credentials, and hash', () => {
  const api = loadCommon()
  assert.equal(
    api.profile('https://www.facebook.com/john.doe-1/allactivity?category_key=LIKEDPOSTS'),
    'https://www.facebook.com/john.doe-1/allactivity'
  )
  assert.equal(
    api.profile('https://facebook.com/example/allactivity/?category_key=LIKEDPOSTS&foo=a%20b'),
    'https://facebook.com/example/allactivity'
  )

  const invalid = [
    '',
    null,
    undefined,
    123,
    {},
    'http://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS',
    'https://facebook.com.evil.com/example/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/../allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/foo/../example/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/./example/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/%2e%2e/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/ex%61mple/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/a..b/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/.hidden/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/example\\..\\other/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com//example/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/example/allactivity/extra?category_key=LIKEDPOSTS',
    'https://www.facebook.com:443/example/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com:8443/example/allactivity?category_key=LIKEDPOSTS',
    'https://user:pass@www.facebook.com/example/allactivity?category_key=LIKEDPOSTS',
    'https://user@www.facebook.com/example/allactivity?category_key=LIKEDPOSTS',
    'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS#section',
    'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS#',
    'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS&category_key=COMMENTS',
    ' https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS'
  ]
  for (const url of invalid) {
    assert.equal(api.profile(url), '', `Expected rejection for ${String(url)}`)
  }
})

test('common.js enforces strict date/time checks and rejects invalid dates instead of producing NaN or bad URLs', () => {
  const api = loadCommon()
  assert.throws(() => api.day('2024-01-01'))
  assert.throws(() => api.day(new Date('invalid')))
  assert.throws(() => api.noon('2024-02-30'))
  assert.throws(() => api.noon('2024-13-01'))
  assert.throws(() => api.noon('2024-3-9'))
  assert.throws(() => api.noon(null))
  assert.throws(() => api.fmt('2024-02-30'))
  assert.throws(() => api.fmt('not-a-date'))
  assert.throws(() => api.distance('2024-02-30', '2024-03-01'))
  assert.throws(() => api.distance('2024-03-01', 'bad'))
  assert.equal(api.distance('2024-03-09', '2024-03-11'), 2)

  for (const badTime of ['25:00', '02:60', '2:00', '02:00:00', 'ab:cd', '', null, 200]) {
    assert.throws(() => api.nextRun(badTime), `Expected nextRun error for ${String(badTime)}`)
  }
  assert.throws(() => api.nextRun('02:00', new Date('bad')))
  assert.throws(() => api.yesterday('2024-01-01'))

  assert.throws(() => api.target({ base: 'https://evil.com/x/allactivity', from: '2024-03-01', to: '2024-03-02' }))
  assert.throws(() => api.target({ base: 'https://www.facebook.com/x/allactivity', from: 'bad', to: '2024-03-02' }))
  assert.throws(() => api.target({ base: 'https://www.facebook.com/x/allactivity', from: '2024-03-05', to: '2024-03-02' }))
})

test('worker.js rejects unauthorized senders and malformed payloads', async () => {
  const h = createWorkerHarness({ runtimeId: 'my-ext-id' })
  const validUrl = 'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS'

  // Unauthorized extension ID / missing ID / missing URL / non-object payloads
  assert.equal(await h.sendMessage({ type: 'start', url: validUrl, from: '2024-01-01', to: '2024-01-02' }, h.panelSender({ id: 'other-ext' })), false)
  assert.equal(await h.sendMessage({ type: 'start', url: validUrl, from: '2024-01-01', to: '2024-01-02' }, { url: h.extOrigin + 'panel.html' }), false)
  assert.equal(await h.sendMessage({ type: 'start', url: validUrl, from: '2024-01-01', to: '2024-01-02' }, { id: 'my-ext-id' }), false)
  assert.equal(await h.sendMessage(null, h.panelSender()), false)
  assert.equal(await h.sendMessage(['start'], h.panelSender()), false)
  assert.equal(await h.sendMessage({ type: 123 }, h.panelSender()), false)
  assert.equal(await h.sendMessage({ type: 'unknown' }, h.panelSender()), false)
  assert.equal(await h.sendMessage({ type: 'start', url: validUrl, from: '2024-01-01', to: '2024-01-02' }, { id: 'my-ext-id', url: 'https://evil.example/panel.html' }), false)

  // Non-string fields on panel commands throw clean error
  const badStart = await h.sendMessage({ type: 'start', url: 123, from: '2024-01-01', to: '2024-01-02' }, h.panelSender())
  assert.match(badStart.error, /Check the dates/)
  const badDates = await h.sendMessage({ type: 'start', url: validUrl, from: '2024-02-30', to: '2024-03-01' }, h.panelSender())
  assert.match(badDates.error, /Check the dates/)
  const badDaily = await h.sendMessage({ type: 'daily', url: validUrl, time: '99:99' }, h.panelSender())
  assert.match(badDaily.error, /select a time/)
  const badDailyType = await h.sendMessage({ type: 'daily', url: validUrl, time: 1200 }, h.panelSender())
  assert.match(badDailyType.error, /select a time/)
  assert.equal(h.localStore.job, undefined)
})

test('worker.js handles full batch lifecycle, count/type validation, duplicate reserve, and history', async () => {
  const h = createWorkerHarness()
  const baseUrl = 'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS'
  const startRes = await h.sendMessage({ type: 'start', url: baseUrl, from: '2024-03-01', to: '2024-03-10' }, h.panelSender())
  assert.equal(startRes, true)
  const job = h.localStore.job
  assert.equal(job.state, 'running')
  assert.equal(h.sessionStore.run, job.run)

  const targetUrl = h.calls.updatedTabs[0].opts.url
  const cs = overrides => h.contentSender(job.tab, targetUrl, overrides)

  // hello requires documentId and matching tab/frame/session
  assert.equal(await h.sendMessage({ type: 'hello' }, cs({ frameId: 1 })), false)
  assert.equal(await h.sendMessage({ type: 'hello' }, cs({ documentId: '' })), false)
  const helloJob = await h.sendMessage({ type: 'hello' }, cs())
  assert.equal(helloJob.doc, 'doc-1')

  // Reject invalid note, date, key, and invalid counts
  assert.equal(await h.sendMessage({ type: 'status', run: job.run, note: 123 }, cs()), false)
  assert.equal(await h.sendMessage({ type: 'status', run: job.run, date: '2024-02-30' }, cs()), false)
  assert.equal(await h.sendMessage({ type: 'reserve', run: job.run, key: '' }, cs()), false)
  assert.equal(await h.sendMessage({ type: 'reserve', run: job.run, key: 42 }, cs()), false)
  assert.equal(await h.sendMessage({ type: 'submitted', run: job.run, count: 5 }, cs()), false)

  assert.equal(await h.sendMessage({ type: 'status', run: job.run, date: '2024-03-05', note: 'Selecting' }, cs()), true)
  assert.equal(await h.sendMessage({ type: 'reserve', run: job.run, key: 'hash-1' }, cs()), true)

  for (const badCount of [-1, 10001, 1.5, '12', NaN, Infinity, {}]) {
    assert.equal(
      await h.sendMessage({ type: 'submitted', run: job.run, count: badCount }, cs()),
      false,
      `Expected rejection for count ${String(badCount)}`
    )
    assert.equal(h.localStore.job.pending, 'hash-1')
  }

  // Valid submitted count
  assert.equal(await h.sendMessage({ type: 'submitted', run: job.run, count: 18 }, cs()), true)
  assert.equal(h.localStore.job.batches, 1)
  assert.equal(h.localStore.job.count, 18)
  assert.equal(h.localStore.job.previous, 'hash-1')

  // Zero count increments unknown
  assert.equal(await h.sendMessage({ type: 'reserve', run: job.run, key: 'hash-2' }, cs()), true)
  assert.equal(await h.sendMessage({ type: 'submitted', run: job.run, count: 0 }, cs()), true)
  assert.equal(h.localStore.job.batches, 2)
  assert.equal(h.localStore.job.count, 18)
  assert.equal(h.localStore.job.unknown, 1)

  // Double reserve pauses job
  assert.equal(await h.sendMessage({ type: 'reserve', run: job.run, key: 'hash-3' }, cs()), true)
  assert.equal(await h.sendMessage({ type: 'reserve', run: job.run, key: 'hash-4' }, cs()), false)
  assert.equal(h.localStore.job.state, 'paused')

  // Resume with reviewed=true clears previous & pending->previous, then done records history
  assert.equal(await h.sendMessage({ type: 'resume', reviewed: true }, h.panelSender()), true)
  const resumed = h.localStore.job
  assert.equal(resumed.state, 'running')
  assert.equal(resumed.previous, undefined)
  assert.equal(resumed.pending, undefined)
  const resumedUrl = h.calls.updatedTabs[1].opts.url
  await h.sendMessage({ type: 'hello' }, h.contentSender(resumed.tab, resumedUrl, { documentId: 'doc-2' }))
  assert.equal(await h.sendMessage({ type: 'done', run: resumed.run }, h.contentSender(resumed.tab, resumedUrl, { documentId: 'doc-2' })), false)
  assert.equal(h.localStore.job.state, 'done')
  assert.equal(h.localStore.history.length, 1)
  assert.equal(h.localStore.history[0].count, 18)
})

test('worker.js launch() recovers cleanly when chrome.tabs.update fails and guards NaN in elapsed/watch', async () => {
  const h = createWorkerHarness({ failTabUpdate: true })
  const baseUrl = 'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS'
  const res = await h.sendMessage({ type: 'start', url: baseUrl, from: '2024-03-01', to: '2024-03-02' }, h.panelSender())
  assert.match(res.error, /Tab update failed/)
  assert.equal(h.localStore.job.state, 'paused')
  assert.equal(h.calls.removedTabs.length, 1)
  assert.equal(Number.isFinite(h.localStore.job.elapsed), true)

  // Corrupt seen/started/elapsed with NaN and verify watch alarm pauses cleanly without NaN elapsed
  h.localStore.job.state = 'running'
  h.localStore.job.seen = NaN
  h.localStore.job.started = undefined
  h.localStore.job.elapsed = NaN
  await h.listeners.onAlarm({ name: 'watch' })
  assert.equal(h.localStore.job.state, 'paused')
  assert.equal(h.localStore.job.elapsed, 0)
})

test('worker.js daily scheduling, tab close, and startup recovery work reliably', async () => {
  const h = createWorkerHarness({
    local: {
      job: {
        base: 'https://www.facebook.com/example/allactivity',
        from: '2024-03-01',
        to: '2024-03-02',
        state: 'running',
        run: 'old-run',
        tab: 55,
        batches: 1,
        count: 5,
        unknown: 0,
        elapsed: 0,
        seen: Date.now(),
        started: Date.now()
      },
      daily: { base: 'https://www.facebook.com/example/allactivity', time: '03:15' }
    },
    session: { run: 'different-run' }
  })

  await h.listeners.onStartup()
  assert.equal(h.localStore.job.state, 'paused')
  assert.match(h.localStore.job.note, /browser restart/)
  assert.ok(h.calls.createdAlarms.some(a => a.name === 'watch'))
  assert.ok(h.calls.createdAlarms.some(a => a.name === 'daily'))

  // Daily alarm skips while job is paused
  await h.listeners.onAlarm({ name: 'daily' })
  assert.ok(h.calls.notifications.some(n => /skipped/.test(n.opts.message)))

  // Stop job, then daily alarm launches a background tab for yesterday
  assert.equal(await h.sendMessage({ type: 'stop' }, h.panelSender()), true)
  assert.equal(h.localStore.job.state, 'stopped')
  await h.listeners.onAlarm({ name: 'daily' })
  assert.equal(h.localStore.job.state, 'running')
  assert.equal(h.localStore.job.daily, true)

  // Closing the tab pauses the running job
  await h.listeners.onRemoved(h.localStore.job.tab)
  assert.equal(h.localStore.job.state, 'paused')
  assert.match(h.localStore.job.note, /tab closed/)
})

test('worker.js handles auth/back transitions and focus errors cleanly', async () => {
  const h = createWorkerHarness()
  const baseUrl = 'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS'
  assert.equal(await h.sendMessage({ type: 'start', url: baseUrl, from: '2024-03-01', to: '2024-03-02' }, h.panelSender()), true)
  const job = h.localStore.job
  const url = h.calls.updatedTabs[0].opts.url
  const cs = () => h.contentSender(job.tab, url)

  await h.sendMessage({ type: 'hello' }, cs())
  assert.equal(await h.sendMessage({ type: 'auth', run: job.run }, cs()), true)
  assert.equal(h.localStore.job.state, 'auth')
  assert.equal(await h.sendMessage({ type: 'back', run: job.run, note: 'Rechecking' }, cs()), true)
  assert.equal(h.localStore.job.state, 'running')
  assert.equal(await h.sendMessage({ type: 'focus' }, h.panelSender()), true)
  assert.equal(h.calls.focusedWindows.length, 1)

  const hBroken = createWorkerHarness({ failTabUpdate: true, local: { job: { ...job, state: 'paused' } } })
  const focusErr = await hBroken.sendMessage({ type: 'focus' }, hBroken.panelSender())
  assert.match(focusErr.error, /no longer open/)
})
