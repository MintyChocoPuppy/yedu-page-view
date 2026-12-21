import {request} from './fork'

// A tiny launcher is the only UI mounted before a manual start. A script
// installed through Userscripts doesn't have a Safari toolbar action.
export function iphone(launch:()=>Promise<void>){
  if(window!==top||location.origin!=='https://chatgpt.com'||document.getElementById('folio-entry'))return
  let starting=false,seen=''
  const host=document.createElement('div')
  host.id='folio-entry'
  const ui=host.attachShadow({mode:'closed'}),style=document.createElement('style')
  style.textContent=':host{all:initial;position:fixed;right:0;bottom:calc(env(safe-area-inset-bottom,0px) + 108px);z-index:2147483643;display:block} :host([hidden]){display:none!important}button{display:block;font:600 14px/1.3 -apple-system,sans-serif;width:44px;min-height:46px;padding:5px 2px 5px 4px;border-radius:16px 0 0 16px;background:#22212bee;border:1px solid #ada2d080;color:#ece5ff;box-shadow:0 2px 10px #0002;touch-action:manipulation}button:disabled{opacity:.55}'
  const button=document.createElement('button')
  button.type='button';button.textContent='页读';button.setAttribute('aria-label','打开页读')
  ui.append(style,button);document.body.append(host)
  const show=()=>{host.hidden=!!document.getElementById('folio-root')||!!document.querySelector('dialog[open]')}
  const run=async()=>{
    if(starting||document.getElementById('folio-root'))return
    button.disabled=starting=true
    try{await launch()}finally{button.disabled=starting=false;show()}
  }
  button.addEventListener('click',e=>{if(e.isTrusted)void run()})
  if(!USERSCRIPT)chrome.runtime.onMessage?.addListener((m,sender,respond)=>{
    if(m?.scope!=='folio-mobile-1'||sender.id!==chrome.runtime.id||window!==top)return
    if(m.op==='toggle'){
      const existing=document.getElementById('folio-root')
      if(existing)existing.dispatchEvent(new Event('folio-close'))
      else void run()
      respond({ok:true})
    }else if(m.op==='attach'&&m.path===location.pathname){
      if(m.reload&&performance.getEntriesByType('navigation')[0]&&
        (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming).type!=='reload')return
      void run();respond({ok:true})
    }
  })
  async function arrived(first=false){
    const path=location.pathname
    if(seen===path&&!first)return
    seen=path
    if(!/\/c\/[^/]+\/?$/.test(path)||document.getElementById('folio-root'))return
    const reload=first&&(performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined)?.type==='reload'
    const state=await request('mobileEntry',{reload})
    if(state?.start&&path===location.pathname&&!document.hidden)void run()
  }
  new MutationObserver(show).observe(document.body,{childList:true})
  window.addEventListener('pageshow',()=>{show();void arrived()})
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){show();void arrived()}})
  window.addEventListener('popstate',()=>{show();void arrived()})
  show();void arrived(true)
}
