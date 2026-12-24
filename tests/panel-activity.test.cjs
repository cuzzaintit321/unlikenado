const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const crypto = require('node:crypto')

const ROOT = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8')

function createElement(id = '') {
  const el = {
    id,
    hidden: false,
    value: '',
    max: '',
    textContent: '',
    children: [],
    options: [],
    open: false,
    add: opt => { el.options.push(opt) },
    append: (...nodes) => { el.children.push(...nodes) },
    replaceChildren: (...nodes) => { el.children = [...nodes] },
    showModal: () => { el.open = true },
    close: () => { el.open = false },
    onclick: null,
    oninput: null,
    onchange: null
  }
  return el
}

function loadPanelHarness(options = {}) {
  const ids = [
    'range', 'from', 'to', 'setup', 'controls', 'pause', 'resume', 'focus',
    'when', 'enable', 'disable', 'badge', 'heading', 'note', 'batches',
    'count', 'progress', 'track', 'eta', 'history', 'error', 'time',
    'review', 'stop', 'cancel', 'accept', 'dialog', 'title', 'summary'
  ]
  const elements = new Map(ids.map(id => [id, createElement(id)]))
  const sentMessages = []
  const intervals = []
  const localData = structuredClone(options.local || {})
  const tabsResult = options.tabs ?? []

  const document = {
    getElementById: id => {
      if (!elements.has(id)) elements.set(id, createElement(id))
      return elements.get(id)
    },
    createElement: tag => createElement(tag)
  }

  const chrome = {
    storage: {
      local: {
        get: async () => structuredClone(localData)
      },
      onChanged: { addListener: () => {} }
    },
    tabs: {
      query: async () => structuredClone(tabsResult)
    },
    runtime: {
      sendMessage: async msg => {
        sentMessages.push(msg)
        return true
      }
    }
  }

  const context = vm.createContext({
    URL,
    Date,
    Option: class Option {
      constructor(text, value) {
        this.text = text
        this.value = value
      }
    },
    document,
    chrome,
    setInterval: fn => {
      intervals.push(fn)
      return intervals.length
    },
    clearInterval: () => {}
  })

  vm.runInContext(read('common.js') + '\n' + read('presets.js') + '\n' + read('panel.js'), context)
  return { elements, sentMessages, localData, context }
}

test('panel.js guards missing tab or tab.url in review() without throwing', async () => {
  for (const tabs of [[], [{}], [{ id: 1 }]]) {
    const h = loadPanelHarness({ tabs })
    await h.elements.get('review').onclick()
    assert.match(h.elements.get('error').textContent, /Open Facebook/)
    assert.equal(h.elements.get('dialog').open, false)
  }

  // Invalid daily time is caught in panel before confirmation
  const validTab = [{ url: 'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS' }]
  const h2 = loadPanelHarness({ tabs: validTab })
  h2.elements.get('time').value = ''
  await h2.elements.get('enable').onclick()
  assert.match(h2.elements.get('error').textContent, /valid daily cleanup time/)
  assert.equal(h2.elements.get('dialog').open, false)

  // Valid review('start') -> dialog -> accept sends normalized message
  const validStart = loadPanelHarness({ tabs: validTab })
  validStart.elements.get('from').value = '2024-03-01'
  validStart.elements.get('to').value = '2024-03-02'
  await validStart.elements.get('review').onclick()
  assert.equal(validStart.elements.get('dialog').open, true)
  assert.match(validStart.elements.get('summary').textContent, /^example\nMar 1, 2024 – Mar 2, 2024/)
  validStart.elements.get('accept').onclick()
  assert.equal(validStart.elements.get('dialog').open, false)
  assert.equal(validStart.sentMessages.length, 1)
  assert.deepEqual(structuredClone(validStart.sentMessages[0]), {
    type: 'start',
    url: 'https://www.facebook.com/example/allactivity?category_key=LIKEDPOSTS',
    from: '2024-03-01',
    to: '2024-03-02',
    time: '',
    reviewed: false
  })
})

test('panel.js render() clamps percent (0..100) and guards days <= 0 / NaN', async () => {
  // Case 1: date earlier than from (over 100%) -> clamped to 100
  const h1 = loadPanelHarness({
    local: {
      job: {
        base: 'https://www.facebook.com/example/allactivity',
        from: '2024-03-05',
        to: '2024-03-06',
        date: '2024-03-01',
        firstDate: '2024-03-06',
        state: 'running',
        note: 'Working',
        batches: 2,
        count: 10,
        elapsed: 60000,
        started: Date.now()
      }
    }
  })
  await h1.context.load()
  assert.equal(h1.elements.get('progress').value, 100)
  assert.match(h1.elements.get('track').textContent, /^100% of date range/)

  // Case 2: corrupted job with from > to (days <= 0) and NaN numbers -> finite 0 progress, no crash
  const h2 = loadPanelHarness({
    local: {
      job: {
        base: 'https://www.facebook.com/example/allactivity',
        from: '2024-03-10',
        to: '2024-03-05',
        date: '2024-03-08',
        state: 'paused',
        note: 'Corrupted range',
        batches: NaN,
        count: NaN,
        elapsed: NaN
      },
      history: [{ from: 'bad', to: '2024-03-05', batches: 1, count: 2, state: 'stopped', at: 1700000000000 }]
    }
  })
  await h2.context.load()
  assert.equal(h2.elements.get('progress').value, 0)
  assert.equal(h2.elements.get('eta').textContent, '—')
  assert.equal(h2.elements.get('batches').textContent, '0')
  assert.equal(h2.elements.get('count').textContent, '0')
  assert.equal(h2.elements.get('history').children.length, 1)
})

test('activity.js rejects NaN and rollover Facebook dates cleanly', async () => {
  for (const badLabel of ['January 99, 2024', 'February 30, 2024', 'April 31, 2024']) {
    const sent = []
    const job = {
      base: 'https://www.facebook.com/example/allactivity',
      from: '2024-01-01',
      to: '2024-12-31',
      run: 'run-1',
      state: 'running'
    }
    const commonCode = read('common.js')
    const url = vm.runInNewContext(commonCode + `;target(${JSON.stringify(job)})`, { URL, Date })

    const makeEl = (tag, text, attrs = {}) => ({
      tagName: tag.toUpperCase(),
      innerText: text,
      isConnected: true,
      parentElement: null,
      getClientRects: () => [{ width: 10, height: 10 }],
      checkVisibility: () => true,
      closest: () => null,
      contains: () => false,
      click: () => {},
      ...attrs
    })
    const allSpan = makeEl('span', 'All')
    const removeBtn = makeEl('button', 'Remove')
    const toolbar = makeEl('div', 'All Remove')
    allSpan.parentElement = toolbar
    const viewBtn = makeEl('button', 'View')
    const bodyText = `Jan 1, 2024\nDec 31, 2024\nLikes and reactions\nAll\nRemove\n${badLabel}\nUser reacted to a post.\n3:15 PM\nView`

    const activitySrc = read('activity.js')
      .replace('setTimeout(r,ms)', 'setTimeout(r,0)')

    toolbar.querySelectorAll = sel => {
      if (sel === 'button,[role=button],span') return [removeBtn]
      return []
    }

    await new Promise(resolve => {
      const ctx = vm.createContext({
        URL,
        Date,
        TextEncoder,
        Uint8Array,
        crypto,
        setTimeout,
        console: { warn: () => {} },
        location: { href: url, reload: () => {} },
        document: {
          body: { innerText: bodyText },
          querySelectorAll: sel => {
            if (sel === 'label,span,[role=checkbox]') return [allSpan]
            if (sel === 'button,[role=button],span,label') return [viewBtn]
            return []
          }
        },
        chrome: {
          runtime: {
            sendMessage: async msg => {
              sent.push(msg)
              if (msg.type === 'hello') return job
              if (msg.type === 'pause') resolve()
              return true
            }
          }
        }
      })
      vm.runInContext(commonCode + '\n' + activitySrc, ctx)
    })

    const pauseMsg = sent.find(m => m.type === 'pause')
    assert.ok(pauseMsg, `Expected pause message for ${badLabel}`)
    assert.match(pauseMsg.note, /Could not parse the Facebook activity date/)
  }
})

test('extension HTML, CSS, and runtime JS uphold security and accessibility invariants', () => {
  const html = read('panel.html')
  assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/)
  assert.match(html, /<progress[^>]*aria-labelledby="track"/)
  assert.match(html, /<dialog[^>]*aria-labelledby="title"[^>]*aria-describedby="summary"/)
  assert.doesNotMatch(html, /\son[a-z]+=/i)
  const buttonTags = html.match(/<button\b[^>]*>/g) || []
  assert.ok(buttonTags.length > 0)
  for (const tag of buttonTags) {
    assert.match(tag, /\btype="button"/, `Missing type="button" on ${tag}`)
  }

  const css = read('panel.css')
  assert.match(css, /:focus-visible/)
  assert.match(css, /prefers-reduced-motion:\s*reduce/)

  for (const jsFile of ['common.js', 'presets.js', 'worker.js', 'activity.js', 'panel.js']) {
    const src = read(jsFile)
    assert.doesNotMatch(src, /\.innerHTML\b|\.outerHTML\b|\beval\(|\bnew Function\(|document\.write\(/, `${jsFile} contains unsafe sink`)
  }
})
