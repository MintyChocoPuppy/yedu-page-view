// Only read the currently mounted conversation. Overlay ownership is explicit,
// so a question can open the very same quiz as its score and retry controls.
export type Kind = 'title' | 'text' | 'user' | 'card' | 'quiz' | 'question' |
  'media' | 'diagram' | 'table' | 'list' | 'code' | 'quote' | 'math' | 'action'
export interface Block {
  key: string
  kind: Kind
  source: HTMLElement
  // Only set by the passive note decoder. The detached source is never live.
  archived?: string
  startsPrompt?: boolean
  target?: HTMLElement
  label?: string
  level?: number
  diagram?: 'flow'|'illustration'|'grid'
  quiz?: {card:HTMLElement; questions:HTMLElement[]; index:number}
}
export interface Turn { key: string; blocks: Block[]; node: HTMLElement; prompt?:string; reply:Block[]; combined:boolean }

// ChatGPT now appends a navigation row below the answer as a sibling of
// its action bar. Only accept the site's own chat links outside user content.
export function sourceLink(turn:HTMLElement){
  const options=[...turn.querySelectorAll<HTMLAnchorElement>('a[href*="/c/"]')].filter(a=>{
    if(a.origin!==location.origin||!/^\/(?:g\/[^/?#]+\/)?c\/[A-Za-z0-9_-]+\/?$/.test(a.pathname)||
       a.closest('[data-turn-response],[data-dil-response],[data-user-message-bubble],[data-message-author-role],.markdown,[data-d-component=card]'))return false
    const label=(a.parentElement?.textContent||'').trim()
    return /^(?:接续自|接續自|分支自|分支来自|分支來自|Branched from|Continued from)\s*/i.test(label)&&
      (!!a.closest('[data-talvt-turn-state]')||!!a.parentElement?.parentElement?.previousElementSibling?.matches('[data-markdown-copy]'))
  })
  return options.length===1?options[0]:undefined
}

const USER = [
  '[data-message-author-role="user"]', '[data-turn="user"]', '[data-turn-user]', '[data-turn-request]',
  '[data-testid="user-message"]', '[data-testid="user-message-content"]',
  '[data-chatgpt-user-message]', '[data-user-message]', '.user-message-bubble-color',
].join(',')
const PROMPT=USER+',[data-user-message-bubble],[data-accepted-prompt-id]'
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
const HIDDEN = '[hidden],[aria-hidden="true"],.sr-only,.visually-hidden,#folio-root,[data-folio-gap]'
const IGNORE = [
  HIDDEN, 'script', 'style', 'noscript', 'template', 'nav', '#prompt-textarea', '[role="toolbar"]',
  '[data-chatgpt-composer]','form[data-composer-placement]','form:has(.ProseMirror[role="textbox"])',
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

// DIL has no dedicated "flowchart" tag. Treat only the closest self-contained
// illustration as a unit. A short SVG between boxes can be a fork, not a picture.
// Neither arbitrary paragraphs nor a wrapper around an answer qualify.
function diagramType(el:HTMLElement):Block['diagram']{
  const kind=el.getAttribute('data-d-component')
  if(kind==='grid')return 'grid'
  if(kind!=='box'&&kind!=='row'&&kind!=='col')return
  const children=[...el.children].filter(c=>!c.matches(HIDDEN))
  if(children.length<2||!el.textContent?.trim()||
    children.some(c=>c.matches('h1,h2,h3,h4,h5,h6,p,[role="heading"],[data-d-component="title"]'))||
    el.querySelector([CARD,CODE,'[data-response-body],.markdown,[data-d-component="radio-group"],[data-d-component="table"],table'].join(',')))return
  const types=children.map(c=>c.getAttribute('data-d-component')||c.localName)
  const rows=types.filter(k=>k==='row').length
  const boxes=types.filter(k=>k==='box').length
  const grid=types.includes('grid')
  const directSVG=children.some(c=>c.matches('img[data-d-component="svg"],svg,[data-d-component="svg"]'))
  const icon=!!el.querySelector('[data-d-component="icon"]')
  if((directSVG||icon)&&(grid||boxes>=2))return 'flow'
  if(directSVG&&(rows||types.includes('caption')||boxes))return 'illustration'
  if(rows>=2&&icon&&children.every(c=>c.matches('[data-d-component="row"],[data-d-component="caption"],[data-d-component="divider"],[data-d-component="box"]')))return 'flow'
  if(grid&&rows&&children.every(c=>c.matches('[data-d-component="row"],[data-d-component="grid"],[data-d-component="box"]')))return 'grid'
}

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
    '[data-talvt-turn-state="in_progress"]','form[data-chatgpt-composer] button[aria-label="停止"]',
    'form[data-chatgpt-composer] button[aria-label="Stop" i]',
    'button[aria-label^="Stop generating" i]', 'button[aria-label^="Stop streaming" i]',
    'button[aria-label^="停止生成"]', 'button[aria-label^="停止流式"]',
    '[data-is-streaming="true"]', '[data-streaming="true"]', '[data-is-streaming=""]', '.result-streaming',
  ].join(','))
}

export function composer(): HTMLElement | null {
  return locate('form[data-chatgpt-composer] .ProseMirror[contenteditable="true"]','#prompt-textarea', '[data-testid="prompt-textarea"]',
    '.ProseMirror[contenteditable="true"]', 'form [contenteditable="true"][role="textbox"]',
    'form textarea[name="prompt-textarea"],main form textarea')
}

export function composerForm(editor:HTMLElement):HTMLElement|null{
  const owner=editor.closest<HTMLElement>('form,[data-chatgpt-composer],[data-testid="composer"]')||
    editor.closest<HTMLElement>('[data-composer-placement],[data-type="unified-composer"]')
  if(!owner||owner.querySelector('[data-virtualized-turn],[data-turn-response],[data-message-author-role]'))return null
  return owner
}

const anonymous = new WeakMap<HTMLElement, string>()
let sequence = 0
function identity(node: HTMLElement): string {
  const accepted=node.getAttribute('data-accepted-prompt-id')||node.querySelector('[data-accepted-prompt-id]')?.getAttribute('data-accepted-prompt-id')
  if(accepted)return 'accepted:'+accepted
  const pairedKey=node.getAttribute('data-turn-key')||node.querySelector('[data-turn-key]')?.getAttribute('data-turn-key')
  if(node.matches('[data-virtualized-turn]')&&pairedKey)return 'pair:'+pairedKey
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

type Emit = (kind: Kind, source: HTMLElement, target?: HTMLElement, level?: number, quiz?:Block['quiz']) => void

const chapter=/^(?:第[〇零一二三四五六七八九十百千万两\d]+\s*[编篇章部卷]|[一二三四五六七八九十百千]+[、．.]\s*\S|(?:chapter|part)\s+(?:[ivxlcdm]+|\d+)\b)/i
const section=/^(?:第[〇零一二三四五六七八九十百两\d]+\s*节|[（(][一二三四五六七八九十百]+[）)])/u
const point=/^(?:[（(]\d+[）)]|[①-⑳])/u
const decimal=/^(\d{1,3}(?:[.．]\d{1,3})+)(?:\s+|[、.．]|(?=[\u4e00-\u9fff]))/u
const numberHeading=/^\d{1,3}(?:[、)）]|[.．](?!\d))/u
// Use hierarchy relative to each response. Markdown often begins at H2, while
// DIL can give both a numbered chapter and a subsection the same HTML tag.
function headingReader(){
  let base=0, chinese=false, nested=false
  return (el:HTMLElement,formal:boolean)=>{
    const text=el.textContent?.replace(/\s+/g,' ').trim()||''
    if(!text)return 0
    if(!formal){
      const bold=el.matches('b,strong')||[...el.children].some(c=>
        c.matches('b,strong')&&c.textContent?.replace(/\s+/g,' ').trim()===text)
      // A bold lead-in followed by prose, a list item or a sentence isn't a section.
      if(text.length>55||/[。；;！!]$/.test(text)||el.querySelector('br,button,img,code,svg,math')||
        (!bold&&!(chapter.test(text)||section.test(text))))return 0
      if(!bold&&/[，。；：,;:]/.test(text))return 0
    }
    const size=el.getAttribute('data-d-size')?.toLowerCase()||''
    const htmlLevel=Number(el.getAttribute('aria-level'))||(/^H[1-6]$/.test(el.tagName)?Number(el.tagName.slice(1)):0)
    const raw=htmlLevel||({xl:1,'2xl':1,lg:2,md:3,sm:4} as Record<string,number>)[size]||0
    if(!base&&raw)base=raw
    const level=raw?Math.max(1,Math.min(6,raw-(base||1)+1)):chinese?2:formal?1:2
    if(chapter.test(text)){chinese=true;nested=false;return 1}
    if(section.test(text)){nested=true;return 2}
    const chain=decimal.exec(text)
    if(chain)return Math.min(6,chain[1].split(/[.．]/).length)
    if(point.test(text))return Math.max(3,level)
    if(numberHeading.test(text)&&chinese)return Math.max(nested?3:2,level)
    return level
  }
}

// A quiz's title and submit action must not be repeated on each question. Find the
// largest wrapper around each group that does not contain another question.
export function quizBoxes(card:HTMLElement,shown:(e:Element)=>boolean=visibility(IGNORE)):HTMLElement[]{
  const candidates = [...card.querySelectorAll<HTMLElement>(GROUP)].filter(el =>
    shown(el) && !el.closest(SEGMENTS) && (!el.matches('fieldset') || !!el.querySelector('input[type="radio"]')))
  const groups = candidates.filter(el => !candidates.some(other => other !== el && other.contains(el)))
  if (!groups.length) return []
  // A single choice among graph modes does not make a diagram a quiz.
  if (groups.length === 1 && !card.matches('[data-d-component="quiz"],.demo-quiz,#demo-quiz') &&
      !groups[0].matches('[data-question],[data-q]')) return []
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
  return [...questions]
}
function splitQuiz(card: HTMLElement, shown: (e: Element) => boolean, emit: Emit): boolean {
  const questions=quizBoxes(card,shown)
  if(!questions.length)return false
  let before = true
  function parts(node: HTMLElement) {
    if (!shown(node)) return
    const index=questions.indexOf(node)
    const quiz={card,questions,index}
    if (index>=0) {
      emit('question', node, card,undefined,quiz)
      before = false
    } else if (questions.some(group => node.contains(group))) {
      for (const child of node.children) parts(child as HTMLElement)
    } else if (node.matches(CLICK) || node.querySelector(CLICK)) {
      emit('action', node, card,undefined,quiz)
    } else if (node.textContent?.trim() || node.querySelector(MEDIA)) {
      emit(before ? 'quiz' : 'text', node, card,undefined,quiz)
    }
  }
  parts(card)
  return true
}

function sample(node: HTMLElement, key: string, shown: (e: Element) => boolean): Block[] {
  const blocks: Block[] = []
  const link=sourceLink(node)
  const prefix=link?.parentElement
  const sourceRow=prefix?.parentElement?.previousElementSibling?.matches('[data-markdown-copy]')?prefix.parentElement:prefix
  const levelOf=headingReader()
  const emit: Emit = (kind, source, target, level,quiz) => {
    const block: Block = { key: key + ':' + blocks.length, kind, source }
    if (target) block.target = target
    if (level) block.level = level
    if (quiz) block.quiz=quiz
    const label = source.getAttribute('aria-label') || source.getAttribute('alt') || source.getAttribute('title')
    if (label) block.label = label
    blocks.push(block)
  }
  function visit(el: HTMLElement, inBody: boolean, userBranch: boolean) {
    if (el===sourceRow||!shown(el)) return
    const body = inBody || el.matches(BODY)
    // One virtualized turn can contain both the prompt and its answer.
    const user = el.matches(USER) || (userBranch && !el.matches(ASSISTANT))
    if (el.matches(CODE)) return emit('code', el, el)
    if (el.matches(CARD)) {
      if (!splitQuiz(el, shown, emit)) emit('card', el, el)
      return
    }
    if (el.matches(SEGMENTS + ',[data-d-component="radio-group"]')) return emit('card', el, el)
    const diagram=diagramType(el)
    if(diagram){
      emit('diagram',el,el)
      blocks[blocks.length-1].diagram=diagram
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
    if (el.matches(HEADING)) {
      if (el.textContent?.trim()) {
        if(user)emit('user',el)
        else emit('title', el, undefined, levelOf(el,true))
      }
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
        const level=!user&&paragraph?levelOf(el,false):0
        const citation=!user&&!level&&el.querySelector('[data-d-component="popover-trigger"][data-d-inline] [data-d-component="badge"] [data-d-component="favicon"]')
        return emit(user ? 'user' : level?'title':'text', el,citation?el:undefined,level)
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
    const promptNode=node.matches(PROMPT)?node:node.querySelector<HTMLElement>(PROMPT)
    const bubble=promptNode?.querySelector<HTMLElement>('[data-user-message-bubble] .whitespace-pre-wrap,.whitespace-pre-wrap')||promptNode
    const prompt=bubble?(bubble.innerText||bubble.textContent||'').trim():undefined
    // Newer paired turns can expose a plain text bubble with no user role.
    // Keep its current typography, but give every new prompt its own boundary.
    if(prompt!==undefined)blocks[0].startsPrompt=true
    const reply=blocks.filter(b=>!b.source.closest(PROMPT)&&b.kind!=='user')
    // Both a combined exchange and separate question/answer rows may be
    // virtualized. Only a response boundary or real reply proves a pairing.
    const combined=!!promptNode&&(!!node.querySelector(ASSISTANT)||!!reply.length)
    const turn:Turn = { key, blocks, node, prompt, reply, combined }
    matches.push(turn)
    seen.set(id, matches)
    turns.push(turn)
  }
  return turns
}
