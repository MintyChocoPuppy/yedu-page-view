// Offline functional regression. The fixture mounts one turn at a time on real
// scroll events. The reader only sees public DOM and receives no test hooks.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { build } from 'esbuild'

import {output} from './paths.mjs'
const packed = new URL('页读-Chrome/reader.js', output)
const fromFile = existsSync(packed) && !process.argv.includes('--source')
const reader = fromFile ? readFileSync(packed, 'utf8') : (await build({
  entryPoints: [fileURLToPath(new URL('../src/main.ts', import.meta.url))],
  bundle: true, write: false, target: 'es2021', format: 'iife',
  loader: { '.css': 'text' }, define: { DEMO: 'false', VERSION: '"source"' },
})).outputFiles[0].text
console.log(fromFile ? 'Packed reader.js' : 'In-memory non-demo bundle')

function installFixture(reuse) {
  const thread = document.querySelector('.thread-scroll-container')
  const list = thread.firstElementChild
  const height = 740, count = 7
  const choices = Array(count).fill(false)
  let current = -1, generation = 0
  list.style.height = count * height + 'px'
  function mount() {
    const id = Math.min(count - 1, Math.floor((thread.scrollTop + thread.clientHeight / 2) / height))
    if (current === id) return
    current = id
    const shell = (reuse && list.firstElementChild) || document.createElement('article')
    shell.dataset.virtualizedTurn = String(id)
    shell.dataset.turnId = 'round-' + id
    shell.dataset.mount = String(++generation)
    shell.style.cssText = 'position:absolute;inset-inline:0;top:' + id * height + 'px;height:' + height + 'px'
    shell.innerHTML = `
      <div data-message-author-role="user" data-message-id="u${id}">Question ${id}</div>
      <div data-turn-response data-local-conversation-final-assistant>
        <div data-final-response data-chatgpt-assistant-response>
          <div data-response-body>
            <div class="markdown"><p>Before ${id}</p></div>
            <div data-dil-source-message-id="a${id}"><div data-dil-response>
              <div data-d-component="card" style="margin-top:190px;padding:16px">
                <div data-d-component="title">Chart ${id}</div>
                <div data-d-component="segmented-control" role="radiogroup">
                  <button data-source="${id}" aria-pressed="${choices[id]}">Toggle ${id}</button>
                </div>
              </div>
            </div></div>
            <div class="markdown"><p>After ${id}</p></div>
          </div>
        </div>
      </div>`
    const button = shell.querySelector('button')
    button.addEventListener('click', () => {
      choices[id] = !choices[id]
      button.setAttribute('aria-pressed', String(choices[id]))
    })
    if (!shell.isConnected) list.replaceChildren(shell)
    list.dataset.virtualizedTurnsBelow = String(count - id - 1)
  }
  thread.scrollTop = 3 * height
  mount()
  // The recycled variant also models deferred rendering after an async update.
  let timer = 0
  thread.addEventListener('scroll', () => {
    if (!reuse) return mount()
    clearTimeout(timer)
    timer = setTimeout(mount, 180)
  })
}

const browser = await chromium.launch({ headless: true })
async function run(reuse) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    offline: true, serviceWorkers: 'block',
  })
  const errors = []
  await context.route('**/*', request => {
    errors.push(request.request().url())
    return request.abort()
  })
  const page = await context.newPage()
  page.setDefaultTimeout(5000)
  page.on('pageerror', e => errors.push(e.message))
  const host = page.locator('#folio-root')
  const turn = page.locator('[data-virtualized-turn]')
  const sheet = host.locator('.folio-page')
  const act = action => host.locator('[data-act="' + action + '"]').click()
  const jump = async n => {
    await act('overview')
    assert.deepEqual(await host.locator('.collection .thumb .user').allTextContents(),
      await host.locator('.track .thumb .user').allTextContents())
    assert.equal(await host.locator('.collection [aria-current=true]').getAttribute('data-jump'),
      await sheet.getAttribute('data-page'))
    await host.locator('.collection [data-jump="' + n + '"]').click()
  }
  const at = async (id, first, last) => {
    await sheet.locator('.user').filter({ hasText: 'Question ' + id }).waitFor({ state: 'attached' })
    assert.equal(Number(await sheet.getAttribute('data-page')), id - first + 1)
    const expected = Array.from({ length: last - first + 1 }, (_, i) => 'Question ' + (i + first))
    assert.deepEqual(await host.locator('.track .thumb .user').allTextContents(), expected)
    assert.equal(await host.locator('.track [aria-current=true] .user').textContent(), 'Question ' + id)
    assert.deepEqual(await sheet.locator('.text').allTextContents(), ['Before ' + id, 'After ' + id])
    assert.equal(await sheet.locator('.card[data-open]').count(), 1)
    assert.equal(await turn.count(), 1)
  }
  try {
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width">
      <title>Offline virtual turns</title>
      <main class="thread-scroll-container" style="height:400px;overflow:auto;overflow-anchor:none">
        <div data-virtualized-turns-below style="position:relative"></div>
      </main><textarea id="prompt-textarea"></textarea>`)
    await page.evaluate(installFixture, reuse)
    const originalMount = Number(await turn.getAttribute('data-mount'))
    await page.addScriptTag({ content: reader })
    await at(3, 3, 3)
    const cardKey = await sheet.locator('.card').getAttribute('data-key')
    await act('note')
    await host.locator('.sheet textarea').fill('Marker for turn 3')
    await act('save')
    await act('overview')
    await act('older')
    await at(2, 2, 3)
    await act('overview')
    await act('newer')
    await at(4, 2, 4)
    await jump(2)
    await at(3, 2, 4)
    assert.equal(await turn.getAttribute('data-virtualized-turn'), '4')
    console.log('Overview jump and bidirectional loading OK')

    async function reopen(first, last, wasPressed) {
      assert.equal(await page.locator('[data-source="3"]').count(), 0)
      assert.equal(await sheet.locator('.card').getAttribute('data-key'), cardKey)
      await sheet.locator('.card[data-open]').click()
      await host.locator('[data-act="resume"]:not([hidden])').waitFor({ state: 'attached' })
      assert.equal(await turn.getAttribute('data-virtualized-turn'), '3')
      assert.ok(Number(await turn.getAttribute('data-mount')) > originalMount)
      const original = page.locator('button[data-source="3"]')
      assert.equal(await original.getAttribute('aria-pressed'), String(wasPressed))
      await original.click()
      assert.equal(await original.getAttribute('aria-pressed'), String(!wasPressed))
      await act('resume')
      await at(3, first, last)
      assert.equal(await sheet.locator('.card .chosen').count(), Number(!wasPressed))
      await act('note')
      assert.equal(await host.locator('.sheet textarea').inputValue(), 'Marker for turn 3')
      await act('save')
    }
    await reopen(2, 4, false)
    await act('home')
    await at(2, 2, 4)
    for (const id of [1, 0]) { await act('prev'); await at(id, id, 4) }
    await act('prev')
    await at(0, 0, 4)
    await act('latest')
    await at(4, 0, 4)
    for (const id of [5, 6]) { await act('next'); await at(id, 0, id) }
    await act('next')
    await at(6, 0, 6)
    await jump(4)
    await at(3, 0, 6)
    await reopen(0, 6, true)
    await act('exit')
    assert.equal(await host.count(), 0)
    assert.deepEqual(errors, [])
    console.log('Seven turns, two remounts, original click handlers, note and boundaries OK')
  } catch (error) {
    console.error({ reuse, current: await turn.getAttribute('data-virtualized-turn'),
      rail: await host.locator('.track .thumb .user').allTextContents(), errors })
    throw error
  } finally { await context.close() }
}
try {
  console.log('Replaced turn shell')
  await run(false)
  console.log('Recycled turn shell')
  await run(true)
} finally { await browser.close() }
