// Optional regeneration of the Windows toolbar icons. These are renderings of
// our own open-book mark. Normal builds use the checked-in PNGs, with no browser.
import {chromium} from 'playwright'
import {readFile,writeFile} from 'node:fs/promises'
const local=path=>new URL('src/'+path,import.meta.url)
const svg=await readFile(local('toolbar.svg'),'utf8')
const browser=await chromium.launch({headless:true})
try{
  const page=await browser.newPage({offline:true})
  for(const size of [16,24,32,48,64,128]){
    const bytes=await page.evaluate(async ({svg,n})=>{
      const img=new Image()
      img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
      await img.decode()
      const canvas=document.createElement('canvas')
      canvas.width=canvas.height=8*n
      const ctx=canvas.getContext('2d')
      ctx.drawImage(img,0,0,8*n,8*n)
      const out=document.createElement('canvas')
      out.width=out.height=n
      const target=out.getContext('2d')
      target.imageSmoothingQuality='high'
      target.drawImage(canvas,0,0,n,n)
      return out.toDataURL('image/png').split(',')[1]
    },{svg,n:size})
    await writeFile(local('toolbar-'+size+'.png'),Buffer.from(bytes,'base64'))
  }
}finally{await browser.close()}
