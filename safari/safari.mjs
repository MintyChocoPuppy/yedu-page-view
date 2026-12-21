import {build} from 'esbuild'
import {writeFile,readFile,mkdir} from 'node:fs/promises'
import {execFileSync} from 'node:child_process'
import {join} from 'node:path'

export async function safari(out,version,worker,bridge){
  const dir=join(out,'页读-iPhone-Safari')
  const ext=join(dir,'WebExtension')
  await mkdir(ext,{recursive:true})
  await writeFile(join(dir,'iPhone使用说明.md'),await readFile('iphone.md'))
  const names=[16,32,48,64,96,128,256,512,1024]
  const icons=Object.fromEntries(names.map(n=>[n,'icon-'+n+'.png']))
  const manifest={manifest_version:3,name:'页读 · 对话翻页',description:'在 Safari 阅读 ChatGPT 对话。分页、目录、页边便条与原生互动。',version,
    icons,action:{default_title:'打开或收起页读',default_icon:{16:icons[16],32:icons[32]}},
    background:{scripts:['worker.js'],persistent:false},
    host_permissions:['https://chatgpt.com/*'],
    content_scripts:[{matches:['https://chatgpt.com/*'],js:['reader.js'],run_at:'document_idle',all_frames:false}]}
  await writeFile(join(ext,'manifest.json'),JSON.stringify(manifest,null,2))
  const user=await readFile('src/userscript.meta','utf8')
  for(const us of [true,false]){
    const bundle=await build({entryPoints:['src/main.ts'],define:{DEMO:'false',SAFARI:'true',USERSCRIPT:String(us),VERSION:JSON.stringify(version)},
      inject:us?['src/userscript.ts']:[],loader:{'.css':'text'},platform:'browser',target:['safari17'],charset:'utf8',bundle:true,write:false,format:'iife',legalComments:'none'})
    const code=bundle.outputFiles[0].text
    const header=us?user.replace('VERSION',version).trim()+'\n':''
    if(us&&(!code.includes('GM.getValue')||!code.includes('folio_iphone_safari')))throw Error('missing transport')
    const start=';(()=>{\n'+(us?'':'const chrome=globalThis.browser||globalThis.chrome;\n')
    await writeFile(us?join(dir,'Folio.user.js'):join(ext,'reader.js'),header+start+code+'\n})();\n')
  }
  const background=await readFile('src/safari-worker.js','utf8')
  const source=worker.slice(worker.indexOf('let openDB'))
  const adapter=bridge
    .replaceAll('点击页读或按 Alt+Shift+B，接入这张便条','点网页的「页读」接入这张便条')
    .replace(/async function attachReader\([\s\S]*?(?=function travel\()/,'')
    .replace('if(result?.windowId!=null)','if(result?.windowId!=null&&chrome.windows?.update)')
    .replace('windowId:client.window,openerTabId:client.tab,url:origin+path','url:origin+path')
    .replace("  if(m.op==='place')","  if(m.op==='mobileEntry')return mobileEntry(c,m)\n  if(m.op==='place')")
    .replace(/  if\(m\.op==='permission'\)[\s\S]*?(?=chrome\.runtime\.onMessage\.addListener)/,
        "  if(m.op==='permission')return {ok:true,auto:true}\n  return {ok:false}\n}\n")
    .replace(/  if\(m\?\.scope==='folio-settings-1'\)[\s\S]*?(?=  if\(m\?\.scope!==scope\))/,'')
    .replace(/if\(id!==t.parent.tab&&!t.expected&&!\(await chrome.permissions.contains\(.+?\)\)\)return/,'')
  if(/chrome\.scripting|permissions\.|settingsReturn|documentIds|connect\.html/.test(adapter))throw Error('unexpected Safari API')
  await writeFile(join(ext,'worker.js'),';(()=>{const chrome=globalThis.browser||globalThis.chrome;\n'+background+'\n'+source+'\n'+adapter+'\n})();')
  execFileSync('python',['-X','utf8','package-safari.py',dir],{stdio:'inherit'})
}
