import {build} from 'esbuild'
import {copyFile,readFile,writeFile,mkdir} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
const cwd=fileURLToPath(new URL('.',import.meta.url))
const ext=join(cwd,'../outputs/页读-Chrome')
process.chdir(cwd)
execFileSync(process.execPath,['node_modules/typescript/bin/tsc'],{stdio:'inherit'})
await mkdir(ext,{recursive:true})
for(const f of ['worker.js','manifest.json'])await copyFile(join('src',f),join(ext,f))
const bundle=async demo=>(await build({
  entryPoints:['src/main.ts'],define:{DEMO:String(demo)},loader:{'.css':'text'},
  platform:'browser',target:['chrome109'],charset:'utf8',bundle:true,write:false,format:'iife',legalComments:'none'
})).outputFiles[0].text
await writeFile(join(ext,'reader.js'),await bundle(false))
const original=await readFile('demo.html','utf8')
if(!original.includes('<!--READER-->'))throw Error('missing demo slot')
const script=await bundle(true)
const html=original.replace('<!--READER-->',()=>'<script>\n'+script.replace(/<\/script/gi,'<\\/script')+'\n</script>')
await writeFile('../outputs/翻页学习·本地演示.html',html)
console.log('TypeScript OK. Extension & local demo ready.')
