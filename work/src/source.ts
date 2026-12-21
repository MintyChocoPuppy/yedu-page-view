// Live references only. Never mutate ChatGPT's tree or request an unmounted turn.
export type Kind = 'title' | 'text' | 'user' | 'card' | 'quiz' | 'question' |
  'media' | 'table' | 'list' | 'code' | 'quote' | 'math' | 'action'
export interface Block {
  key: string
  kind: Kind
  source: HTMLElement
  target?: HTMLElement
  label?: string
  level?: number
}
export interface Turn { key: string; blocks: Block[]; node: HTMLElement }

const USER = [
  '[data-message-author-role="user"]', '[data-turn="user"]', '[data-turn-user]', '[data-turn-request]',
  '[data-testid="user-message"]', '[data-testid="user-message-content"]',
  '[data-chatgpt-user-message]', '[data-user-message]', '.user-message-bubble-color',
].join(',')
const ASSISTANT = [
  '[data-message-author-role="assistant"]', '[data-turn="assistant"]', '[data-turn-response]',
  '[data-final-response]', '[data-chatgpt-assistant-response]', '[data-local-conversation-final-assistant]',
  '[data-testid="assistant-message"]', '[data-testid="assistant-message-content"]',
].join(',')
const SHELL = [
  '[data-virtualized-turn]', '[data-turn-id]', '[data-message-id]', '[data-testid^="conversation-turn-"]',
  '[data-testid="conversation-turn"]',
].join(',')
const BODY = '.markdown,[data-response-body],[data-dil-source-message-id],[data-dil-response]'
const TURN = [SHELL, USER, ASSISTANT, BODY].join(',')
const HIDDEN = '[hidden],[aria-hidden="true"],.sr-only,.visually-hidden,#folio-root'
const IGNORE = [
  HIDDEN, 'script', 'style', 'noscript', 'template', 'nav', '#prompt-textarea', '[role="toolbar"]',
  '[data-message-actions]', '[data-turn-actions]', '[data-testid*="turn-action"]',
  '[data-testid*="message-actions"]', '[data-testid*="copy-code"]', '[data-testid="composer"]',
  'button[data-testid*="copy"]', 'button[aria-label="Copy" i]', 'button[aria-label="复制"]',
  '[data-d-component="divider"]', '[data-d-component="spacer"]', '[data-d-component="loading-block"]',
  '.message-actions', '[data-message-author-role="system"]', '[data-message-author-role="tool"]',
].join(',')
const CARD = [
  '[data-d-component="card"]', '[data-client-defined-widget]', '[data-d-component="quiz"]',
  '[data-d-component="interactive"]', '#demo-diagram', '#demo-harmonic', '#demo-frequency', '#demo-quiz',
  '.demo-diagram', '.demo-frequency', '.demo-quiz',
].join(',')
const SEGMENTS = '[data-d-component="segmented-control"],[role="tablist"],.segmented-control'
const GROUP = '[data-d-component="radio-group"],[role="radiogroup"],[data-question],[data-q],fieldset'
const CLICK = 'button,[role="button"],[data-d-component="button"]'
const MEDIA = 'figure,picture,img,video,iframe,canvas,audio,svg[role="img"],[data-d-component="image"],[data-d-component="svg"]'
const FORMULA = '.katex-display,.math-display,[data-math-display],math[display="block"]'
const HEADING = 'h1,h2,h3,h4,h5,h6,[role="heading"],[data-d-component="title"],[data-d-component="heading"]'
const TABLE = 'table,[role="table"],[data-d-component="table"],[data-d-component="grid"]'
const CODE = 'pre,[data-client-defined-widget="code_block"],[data-d-component="code-block"]'

// Scope visibility caching to one read. A previously hidden answer can be revealed later.
function visibility(exclude = HIDDEN) {
  const cache = new WeakMap<Element, boolean>()
  function shown(el: Element): boolean {
    const known = cache.get(el)
    if (known !== undefined) return known
    let ok = !el.matches(exclude) && (!el.parentElement || shown(el.parentElement))
    if (ok) {
      const style = getComputedStyle(el)
      ok = style.display !== 'none' && style.visibility !== 'hidden' && style.visibility !== 'collapse'
    }
    cache.set(el, ok)
    return ok
  }
  return shown
}

function locate(...selectors: string[]): HTMLElement | null {
  const shown = visibility()
  for (const selector of selectors) {
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      if (shown(el)) return el
    }
  }
  return null
}

export function findRoot(): HTMLElement | null {
  return locate('.thread-scroll-container', '[data-testid="conversation-thread"],[data-conversation-thread]',
    'main#main', 'main,[role="main"]') ?? (locate(TURN) ? document.body : null)
}

export function streaming(): boolean {
  return !!locate([
    '[data-testid="stop-button"]', '[data-testid="stop-generating-button"]',
    'button[aria-label^="Stop generating" i]', 'button[aria-label^="Stop streaming" i]',
    'button[aria-label^="停止生成"]', 'button[aria-label^="停止流式"]',
    '[data-is-streaming="true"]', '[data-streaming="true"]', '[data-is-streaming=""]', '.result-streaming',
  ].join(','))
}

export function composer(): HTMLElement | null {
  return locate('#prompt-textarea', '[data-testid="prompt-textarea"]',
    '.ProseMirror[contenteditable="true"]', 'form [contenteditable="true"][role="textbox"]',
    'form textarea[name="prompt-textarea"],main form textarea')
}

const anonymous = new WeakMap<HTMLElement, string>()
let sequence = 0
function identity(node: HTMLElement): string {
  for (const attr of ['data-message-id', 'data-turn-id', 'data-dil-source-message-id']) {
    const id = node.getAttribute(attr) || node.querySelector('[' + attr + ']')?.getAttribute(attr)
    if (id) return (attr === 'data-turn-id' ? 'turn:' : 'message:') + id
  }
  const test = node.getAttribute('data-testid')
  if (test?.startsWith('conversation-turn-')) return test
  const virtual = node.getAttribute('data-virtualized-turn')
  if (virtual && virtual !== 'true' && virtual !== 'false') return 'virtual:' + virtual
  if (!anonymous.has(node)) anonymous.set(node, 'mounted:' + ++sequence)
  return anonymous.get(node)!
}

type Emit = (kind: Kind, source: HTMLElement, target?: HTMLElement, level?: number) => void

// A quiz's title and submit action must not be repeated on each question. Find the
// largest wrapper around each group that does not contain another question.
function splitQuiz(card: HTMLElement, shown: (e: Element) => boolean, emit: Emit): boolean {
  const candidates = [...card.querySelectorAll<HTMLElement>(GROUP)].filter(el =>
    shown(el) && !el.closest(SEGMENTS) && (!el.matches('fieldset') || !!el.querySelector('input[type="radio"]')))
  const groups = candidates.filter(el => !candidates.some(other => other !== el && other.contains(el)))
  if (!groups.length) return false
  // A single choice among graph modes does not make a diagram a quiz.
  if (groups.length === 1 && !card.matches('[data-d-component="quiz"],.demo-quiz,#demo-quiz') &&
      !groups[0].matches('[data-question],[data-q]')) return false
  const questions = new Set<HTMLElement>()
  for (const group of groups) {
    let box = group
    while (box.parentElement && box.parentElement !== card) {
      const parent = box.parentElement
      if (groups.some(other => other !== group && parent.contains(other))) break
      box = parent
      if (box.matches('[data-question],[data-q],fieldset,[data-d-component="box"]')) break
    }
    questions.add(box)
  }
  let before = true
  function parts(node: HTMLElement) {
    if (!shown(node)) return
    if (questions.has(node)) {
      emit('question', node, node)
      before = false
    } else if (groups.some(group => node.contains(group))) {
      for (const child of node.children) parts(child as HTMLElement)
    } else if (node.matches(CLICK) || node.querySelector(CLICK)) {
      emit('action', node, node)
    } else if (node.textContent?.trim() || node.querySelector(MEDIA)) {
      emit(before ? 'quiz' : 'text', node, card)
    }
  }
  parts(card)
  return true
}

function sample(node: HTMLElement, key: string, shown: (e: Element) => boolean): Block[] {
  const blocks: Block[] = []
  const emit: Emit = (kind, source, target, level) => {
    const block: Block = { key: key + ':' + blocks.length, kind, source }
    if (target) block.target = target
    if (level) block.level = level
    const label = source.getAttribute('aria-label') || source.getAttribute('alt') || source.getAttribute('title')
    if (label) block.label = label
    blocks.push(block)
  }
  function visit(el: HTMLElement, inBody: boolean, userBranch: boolean) {
    if (!shown(el)) return
    const body = inBody || el.matches(BODY)
    // One virtualized turn can contain both the prompt and its answer.
    const user = el.matches(USER) || (userBranch && !el.matches(ASSISTANT))
    if (el.matches(CODE)) return emit('code', el, el)
    if (el.matches(CARD)) {
      if (!splitQuiz(el, shown, emit)) emit('card', el, el)
      return
    }
    if (el.matches(SEGMENTS + ',[data-d-component="radio-group"]')) return emit('card', el, el)
    if (el.matches(HEADING)) {
      const level = Number(el.getAttribute('aria-level') || el.tagName.slice(1)) || 2
      if (el.textContent?.trim()) emit('title', el, undefined, level)
      return
    }
    if (el.matches(TABLE)) return emit('table', el, el)
    if (el.matches('ul,ol,dl,[data-d-component="list"]')) return emit('list', el)
    if (el.matches('blockquote')) return emit('quote', el)
    if (el.matches(FORMULA)) return emit('math', el)
    if (el.matches(MEDIA)) return emit('media', el, el)
    if (el.matches(CLICK)) {
      if (el.querySelector('picture,img,canvas,video')) return emit('media', el, el)
      if ((body && el.textContent?.trim()) || el.hasAttribute('data-d-component')) emit('action', el, el)
      return
    }
    // Walk through all layout wrappers, including siblings of a DIL response.
    // Stop at a whole semantic block so inline math, strong text and links stay intact.
    const paragraph = el.matches('p,[data-d-component="text"],[data-d-component="paragraph"]') ||
      (user && el.classList.contains('whitespace-pre-wrap'))
    const ownText = [...el.childNodes].some(c => c.nodeType === Node.TEXT_NODE && c.textContent?.trim())
    const inline = [...el.children].every(c => !c.hasAttribute('data-d-component') &&
      c.matches('span,b,i,em,strong,u,a,code,small,sub,sup,br,mark,s,del'))
    if (paragraph || inline || (ownText && el.matches(USER + ',' + ASSISTANT))) {
      const formula = el.querySelector<HTMLElement>(FORMULA)
      if (formula && !ownText && formula.textContent?.trim() === el.textContent?.trim() && shown(formula)) {
        return emit('math', formula)
      }
      if ((ownText || [...el.children].some(c => shown(c) && c.textContent?.trim())) &&
          !el.querySelector([CARD, TABLE, CODE, 'iframe'].join(','))) {
        return emit(user ? 'user' : 'text', el)
      }
    }
    for (const child of el.children) visit(child as HTMLElement, body, user)
  }
  visit(node, false, false)
  return blocks
}

export function readTurns(root: HTMLElement): Turn[] {
  const turns: Turn[] = []
  const shown = visibility(IGNORE)
  const seen = new Map<string, Turn[]>()
  const candidates = root.matches(TURN) ? [root] : root.querySelectorAll<HTMLElement>(TURN)
  for (const node of candidates) {
    const parent = node.parentElement?.closest(TURN)
    if ((parent && root.contains(parent)) || !shown(node)) continue
    // A single server id can back separate prompt/answer siblings or multiple
    // response fragments. Only discard an identical duplicate of a mounted turn.
    const id = identity(node)
    const matches = seen.get(id) || []
    const key = matches.length ? id + ':part:' + matches.length : id
    const blocks = sample(node, key, shown)
    if (!blocks.length) continue
    if (matches.some(t => t.blocks.length === blocks.length &&
      t.blocks[0].kind === blocks[0].kind && t.node.isEqualNode(node))) continue
    const turn = { key, blocks, node }
    matches.push(turn)
    seen.set(id, matches)
    turns.push(turn)
  }
  return turns
}
