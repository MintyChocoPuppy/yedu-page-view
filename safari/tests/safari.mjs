import assert from 'node:assert/strict'
import {webkit,chromium} from 'playwright'
import {mkdtemp,readFile,cp,writeFile,rm} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {output,hitControl} from './paths.mjs'
import {pageHtml} from './site.mjs'
const dir=fileURLToPath(new URL('页读-iPhone-Safari/',output))
const ext=join(dir,'WebExtension')
const us=await readFile(join(dir,'Folio.user.js'),'utf8')
const native=await readFile(join(ext,'reader.js'),'utf8')
const worker=await readFile(join(ext,'worker.js'),'utf8')
const mf=JSON.parse(await readFile(join(ext,'manifest.json'),'utf8'))
assert.deepEqual(mf.host_permissions,['https://chatgpt.com/*'])
assert.equal(mf.background.persistent,false)
assert(!mf.permissions&&!mf.content_scripts[0].all_frames)
assert(!/chrome\.scripting|chrome\.permissions|documentIds:|settingsReturn|connect\.html/.test(worker))
assert(!us.includes('@require')&&!us.includes('@connect')&&!us.includes('@updateURL'))
assert(us.startsWith('// ==UserScript==\n')&&us.includes('@inject-into  content'))
assert.equal(us.match(/@match /g).length,1)
for(const body of [native,us,worker])assert(!/\b(fetch\s*\(|WebSocket\s*\(|XMLHttpRequest\s*\(|\beval\s*\()/.test(body))
const viewport={width:393,height:852}
const url='https://chatgpt.com/c/mock-book'
async function test(variant){
  const userscript=variant==='userscript',apple=variant!=='mv3'
  let b,ctx,tmp
  const errors=[],net=[]
  try{
    if(apple){
      b=await webkit.launch({headless:true})
      ctx=await b.newContext({viewport,isMobile:true,hasTouch:true,deviceScaleFactor:3})
    }else{
      tmp=await mkdtemp(resolve('ios-check-'))
      const folder=join(tmp,'safari')
      await cp(ext,folder,{recursive:true})
      // Chrome only accepts a service worker. The JS, content script,
      // permissions and host matching are the unmodified Safari files.
      await writeFile(join(folder,'manifest.json'),JSON.stringify({...mf,background:{service_worker:'worker.js'}}))
      ctx=await chromium.launchPersistentContext(join(tmp,'profile'),{headless:true,channel:'chromium',viewport,hasTouch:true,args:['--proxy-server=http://127.0.0.1:9','--disable-extensions-except='+folder,'--load-extension='+folder,'--disable-background-networking']})
    }
    ctx.on('weberror',e=>{errors.push(e.error().message);console.error(variant,e.error().message)})
    ctx.setDefaultTimeout(7500)
    const html=pageHtml.replace('<meta charset=utf-8>','<meta charset=utf-8><meta name="viewport" content="width=device-width, initial-scale=1">')
    await ctx.route('**/*',r=>{
      if(r.request().url()===url)return r.fulfill({body:html,contentType:'text/html;charset=utf-8'})
      if(!r.request().url().endsWith('/favicon.ico'))net.push(r.request().url())
      return r.abort()
    })
    if(apple){
      // Supply a process-local test double for the Userscripts storage API.
      // No interaction with any Apple device, account, app or user profile.
      const memory=new Map()
      await ctx.exposeBinding('fixtureStore',(_,op,key,value)=>{
        if(op==='get')return memory.get(key)??value
        if(op==='keys')return [...memory.keys()]
        if(op==='set')memory.set(key,value)
        else memory.delete(key)
      })
      const GMmock="const GM={getValue:(k,d)=>fixtureStore('get',k,d),setValue:(k,v)=>fixtureStore('set',k,v),listValues:()=>fixtureStore('keys'),deleteValue:k=>fixtureStore('del',k),getTab:()=>fixtureStore('get','tab',{}),saveTab:t=>fixtureStore('set','tab',t)};"
      const eventPage=String.raw`
        function mockPort(){
          const list=new Set()
          return {addListener:f=>list.add(f),removeListener:f=>list.delete(f),fire:(m,from)=>new Promise(resolve=>{
            let response=false
            for(const f of list)if(f(m,from,val=>{response=true;resolve(structuredClone(val))}))response=true
            if(!response)resolve()
          })}
        }
        const bg=mockPort(),page=mockPort(),dummy={addListener(){}},id='webkit-extension'
        const current=()=>({id:1,windowId:2,incognito:false,active:true,url:location.href})
        window.browser={runtime:{id,onMessage:bg,onStartup:dummy},tabs:{onCreated:dummy,onRemoved:dummy,onUpdated:dummy,query:async()=>[current()],sendMessage:(tab,m)=>page.fire(m,{id})},action:{onClicked:dummy,setBadgeText:async()=>{},setTitle:async()=>{}}}
      `
      const port=eventPage+worker+"\nwindow.browser={runtime:{id,onMessage:page,sendMessage:m=>bg.fire(structuredClone(m),{id,tab:current(),frameId:0,url:location.href})}};\n"
      await ctx.addInitScript({content:"document.addEventListener('DOMContentLoaded',()=>{\n"+(userscript?GMmock+us:port+native)+"\n},{once:true})"})
    }
    const p=ctx.pages()[0]||await ctx.newPage()
    const root=p.locator('#folio-root'),page=root.locator('.stage > .phone .folio-page')
    const wait=i=>root.locator('.stage > .phone .folio-page[data-page="'+i+'"] .piece').first().waitFor()
    const act=a=>hitControl(root,a,false,true)
    await p.goto(url)
    assert.equal(await root.count(),0)
    await p.locator('#folio-entry').tap()
    await page.locator('.piece').first().waitFor()
    const chapter=async()=>{await act('toc');await root.locator('.outline-item').filter({hasText:'一、向量'}).tap()}
    await chapter()
    const circle=root.locator('.chat-orb')
    await circle.tap()
    assert.equal(await circle.getAttribute('aria-expanded'),'false')
    await p.waitForTimeout(320);await circle.tap()
    assert.equal(await circle.getAttribute('aria-expanded'),'true')
    await root.locator('.phone .page-number').tap()
    await root.locator('.film .thumb[data-preview]').tap()
    await root.locator('.film').waitFor({state:'hidden'})
    const focus=await page.getAttribute('data-page'),last=await root.locator('.stage>.film .track>.thumb').count()
    await page.locator('.card').tap()
    await p.locator('[data-folio-live] [data-toggle]').tap()
    assert.equal(await p.locator('[data-folio-live] [data-toggle]').textContent(),'可操作')
    await act('resume')
    await act('latest');await wait(last)
    await act('ask')
    const form=p.locator('form[data-folio-live]')
    assert.equal(await form.locator('.ProseMirror').innerText(),'保留在正文的草稿')
    await act('resume')
    await act('note')
    await root.locator('.sheet textarea').fill('一次本机笔记')
    assert.equal(await root.locator('.sheet.margin.compact').count(),1)
    await act('save')
    await root.locator('.phone .page-tools .marked').waitFor()
    await p.waitForTimeout(280)
    await p.reload()
    if(!await root.count())await p.locator('#folio-entry').waitFor({state:'attached'})
    await wait(last)
    await act('note')
    assert.equal(await root.locator('textarea').inputValue(),'一次本机笔记')
    await act('save')
    await chapter();await wait(focus)
    await act('page-ask')
    await act('create-branch')
    await root.locator('.branch-sheet').waitFor({state:'attached',timeout:12000})
    await form.locator('.ProseMirror').fill('单独一问')
    await form.locator('button[type=submit]').tap()
    await p.waitForURL(/mock-spa$/)
    await root.locator('.branch-sheet .note-answer').filter({hasText:'仅属于当前分支'}).waitFor()
    await root.locator('.branch-sheet .note-state').filter({hasText:'独立聊天'}).waitFor({state:'attached'})
    await root.locator('.branch-sheet [data-act=branch-home]').tap()
    await p.waitForURL(url)
    await root.locator('.stage:not(.room) .note-answer .piece').first().waitFor({timeout:10000})
    assert.equal(await page.getAttribute('data-page'),focus)
    assert.equal(await p.locator('[data-path="/c/mock-book"] .ProseMirror').innerText(),'保留在正文的草稿')
    assert.equal(await p.locator('body').getAttribute('data-error'),null)
    await act('continue-note')
    await form.waitFor()
    assert(p.url().endsWith('/c/mock-spa'))
    assert.equal(await p.locator('body').getAttribute('data-creates'),'1')
    await act('resume')
    assert.deepEqual(net,[])
    assert.deepEqual(errors,[])
    console.log(variant,'393x852 · manual start, real DOM widget/editor, saved draft, reload, local memo, verified fork/reply/return/reopen OK')
  }catch(e){
    const p=ctx?.pages()[0]
    if(p)console.error(variant,await p.evaluate(()=>{const r=document.querySelector('#folio-root')?.shadowRoot
      return [location.pathname,document.querySelector('#folio-entry')?.hidden,r?.querySelector('.fork-panel')?.textContent?.slice(0,150),r?.querySelector('.notice:not([hidden])')?.textContent,r?.querySelector('.note-state')?.textContent,r?.querySelector('.folio-page')?.dataset.page,!!document.querySelector('[data-folio-live]'),innerWidth,innerHeight]}).catch(()=>null))
    throw e
  }finally{
    await ctx?.close();await b?.close()
    if(tmp)await rm(tmp,{recursive:true,force:true,maxRetries:3})
  }
}
for(const variant of process.argv[2]?[process.argv[2]]:['userscript','eventpage','mv3'])await test(variant)
