import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {resolve,dirname} from 'node:path'
import vm from 'node:vm'
import {fileURLToPath} from 'node:url'
import {output,hitControl} from './paths.mjs'
const ext=fileURLToPath(new URL('页读-Chrome',output))
const manifest=JSON.parse(await readFile(resolve(ext,'manifest.json'),'utf8'))
assert.deepEqual(manifest.permissions,['activeTab','scripting'])
assert(!manifest.host_permissions && !manifest.content_scripts)
const worker=await readFile(resolve(ext,'worker.js'),'utf8')
const bundle=await readFile(resolve(ext,'reader.js'),'utf8')
const sim=await readFile('demo.html','utf8')
let handler
let used=0
const chrome={action:{onClicked:{addListener:cb=>handler=cb},setBadgeText:async()=>{},setTitle:async()=>{}},scripting:{executeScript:async opts=>{assert.equal(opts.target.tabId,5);assert.equal(opts.files[0],'reader.js');used++}}}
vm.runInNewContext(worker,{chrome})
for(const url of ['https://example.com','https://chatgpt.com.example.org/','http://chatgpt.com/','file:///test']){
 await handler({id:1,url})
}
assert.equal(used,0)
await handler({id:5,url:'https://chatgpt.com/c/test'});assert.equal(used,1)
console.log('Manifest + domain guard + invocation OK')
const profile=await mkdtemp(resolve('test-profile-'))
const ctx=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--disable-background-networking','--no-first-run']})
try{
const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:12000})
assert.equal(await sw.evaluate(()=>chrome.runtime.getManifest().name),manifest.name)
console.log('Unpacked production extension service worker started in Chrome for Testing')
const page=ctx.pages()[0]||await ctx.newPage()
const errors=[]
page.on('pageerror',e=>errors.push(e.message))
const urls=[]
await ctx.route('**/*',route=>{
  const url=route.request().url()
  if(url==='https://chatgpt.com/c/fictional-fixture')return route.fulfill({status:200,body:sim,contentType:'text/html;charset=utf-8'})
  urls.push(url.split('/')[2]);return route.abort()
})
await page.goto('https://chatgpt.com/c/fictional-fixture',{waitUntil:'domcontentloaded'})
page.setDefaultTimeout(4000)
const shell=page.locator('#folio-root')
const hit=name=>hitControl(shell,name)
const cur=async()=>Number(await shell.locator('.folio-page').getAttribute('data-page'))
const injection=async()=>page.addScriptTag({content:bundle})
await page.keyboard.press('Alt+Shift+b')
try{await shell.waitFor({state:'attached',timeout:1100});console.log('Real extension action shortcut worked')}catch{console.log('No toolbar action in headless. Loading production bundle directly in synthetic test document.');await injection()}
await hit('home')
assert.equal(await shell.getAttribute('data-version'),manifest.version)
await hit('note')
await shell.locator('.sheet textarea').fill('第一个坐标点。')
await hit('save')
await page.keyboard.press('ArrowRight')
assert.equal(await cur(),2)
await page.keyboard.press('ArrowLeft')
assert.equal(await cur(),1)
await hit('note')
assert.equal(await shell.locator('.sheet textarea').inputValue(),'第一个坐标点。')
await hit('save')
const swiping=async (from,to)=>{
 await from.hover()
 await page.mouse.down()
 // The thumbnail strip uses pointer capture, so the destination thumbnail
 // moves with the drag. Send a single movement, without Playwright retries.
 await to.hover({force:true})
 await page.mouse.up()
}
await shell.locator('.phone .page-number').click()
await swiping(shell.locator('.track [data-jump="5"]'),shell.locator('.track [data-jump="2"]'))
assert.ok(await cur()>=3)
await page.keyboard.press('Home')
assert.equal(await cur(),1)
console.log('Notes, keyboard and thumbnail dragging OK')
const pages=await shell.locator('.track [data-jump]').count()
assert.ok(pages>=6)
for(let i=0;i<44;i++)await page.keyboard.press(i%2?'Home':'End')
assert.equal(await cur(),1)
await page.setViewportSize({width:393,height:852})
assert.equal(await shell.locator('.track [data-jump]').count(),pages)
await hit('exit')
await shell.waitFor({state:'detached'})
console.log('44 cross-book jumps and viewport change OK')
const text=('❄️🧑‍⚕️乙组测试。长段内容保持原样，ABcd.中文，𠮷！').repeat(115)
await page.evaluate(s=>{const root=document.querySelector('#demo-conversation');root.replaceChildren()
 const t=document.createElement('article');t.setAttribute('data-message-author-role','assistant')
 const p=document.createElement('p'),i=document.createElement('strong');i.textContent=s;p.append(i);t.append(p);root.append(t)},text)
await injection()
await hit('home')
const take=await shell.locator('.track [data-jump]').count()
const pieces=[]
for(let n=0;n<take;n++){
 pieces.push(await shell.locator('.folio-page .body').allTextContents())
 if(n<take-1)await page.keyboard.press('ArrowRight')
}
assert.equal(pieces.flat().join(''),text)
await injection()
assert.equal(await shell.count(),0)
console.log('Long Unicode paragraphs rejoin exactly across '+take+' pages. Re-injection cleanly closed.')
assert.deepEqual(errors,[])
assert.ok(urls.every(u=>u==='chatgpt.com'))
}finally{
  await ctx.close()
  if(dirname(profile)===process.cwd()&&profile.startsWith(resolve('test-profile-')))await rm(profile,{recursive:true,force:true,maxRetries:3})
}
