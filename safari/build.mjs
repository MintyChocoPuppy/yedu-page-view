import {build} from 'esbuild'
import {safari} from './safari.mjs'
import {copyFile,readFile,writeFile,mkdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const cwd=fileURLToPath(new URL('.',import.meta.url))
const out=join(cwd,process.env.FOLIO_STAGE==='1'?'stage':'../outputs')
const ext=join(out,'页读-Chrome')
process.chdir(cwd)
execFileSync(process.execPath,['node_modules/typescript/bin/tsc'],{stdio:'inherit'})
await mkdir(ext,{recursive:true})
for(const f of ['connect.html','connect.js','manifest.json'])await copyFile(join('src',f),join(ext,f))
const worker=await readFile('src/worker.js','utf8')
const bridge=await readFile('src/bridge.js','utf8')
await writeFile(join(ext,'worker.js'),worker+'\nif(chrome.runtime?.onMessage&&chrome.tabs?.onCreated){\n'+bridge+'\n}\n')
const {version}=JSON.parse(await readFile('src/manifest.json','utf8'))
const bundle=async demo=>(await build({
  entryPoints:['src/main.ts'],define:{DEMO:String(demo),SAFARI:'false',USERSCRIPT:'false',VERSION:JSON.stringify(version)},loader:{'.css':'text'},
  platform:'browser',target:['chrome114'],charset:'utf8',bundle:true,write:false,format:'iife',legalComments:'none'
})).outputFiles[0].text
await writeFile(join(ext,'reader.js'),await bundle(false))
const original=await readFile('demo.html','utf8')
if(!original.includes('<!--READER-->'))throw Error('missing demo slot')
const script=await bundle(true)
const html=original.replace('<!--READER-->',()=>'<script>\n'+script.replace(/<\/script/gi,'<\\/script')+'\n</script>')
await writeFile(join(out,'翻页学习·本地演示.html'),html)
await safari(out,version,worker,bridge)
console.log('TypeScript OK. Chrome extension, offline demo and both iPhone packages ready.')
