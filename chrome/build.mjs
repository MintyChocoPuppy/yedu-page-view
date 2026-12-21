import {build} from 'esbuild'
import {createHash} from 'node:crypto'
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
const {version,icons}=JSON.parse(await readFile('src/manifest.json','utf8'))
for(const [size,file] of Object.entries(icons)){
  const png=await readFile(join('src',file))
  if(png.toString('ascii',1,4)!=='PNG'||png.readUInt32BE(16)!==+size||png.readUInt32BE(20)!==+size)throw Error('Icon '+size)
  await writeFile(join(ext,file),png)
}
// Keep the exact source viewBox, path and fill of the standalone, black
// OpenAI Blossom. Only these fixed constants reach the extension DOM.
const svg=await readFile('src/OAI_OpenAI-Blossom_Black.svg')
if(createHash('sha256').update(svg).digest('hex')!=='75c1e9fffa5e8c437bec1d67197a73992bca45d166c6ff23215185dea8fae92a')
  throw Error('Unexpected Blossom asset')
const [,viewBox,d,fill]=svg.toString().match(/viewBox="([^"]+)"[^>]*>\s*<path d="([^"]+)" fill="([^"]+)"\s*\/>/)||[]
if(!d||fill!=='black'||viewBox!=='0 0 716 716')throw Error('Missing vector')
const blossom=JSON.stringify({viewBox,d,fill})
const bundle=async demo=>(await build({
  entryPoints:['src/main.ts'],define:{BLOSSOM:blossom,DEMO:String(demo),SAFARI:'false',USERSCRIPT:'false',VERSION:JSON.stringify(version)},loader:{'.css':'text'},
  platform:'browser',target:['chrome114'],charset:'utf8',bundle:true,write:false,format:'iife',legalComments:'none'
})).outputFiles[0].text
await writeFile(join(ext,'reader.js'),await bundle(false))
const original=await readFile('demo.html','utf8')
if(!original.includes('<!--READER-->'))throw Error('missing demo slot')
const script=await bundle(true)
const html=original.replace('<!--READER-->',()=>'<script>\n'+script.replace(/<\/script/gi,'<\\/script')+'\n</script>')
await writeFile(join(out,'翻页学习·本地演示.html'),html)
console.log('TypeScript, local vector, Chrome toolbar, Windows extension and offline demo OK.')
