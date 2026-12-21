import assert from 'node:assert/strict'
import {chromium} from 'playwright'
import {readFile} from 'node:fs/promises'
import {output} from './paths.mjs'

const bundle=await readFile(new URL('页读-Chrome/reader.js',output),'utf8')
const box=(s,more='')=>'<div data-d-component="box" data-d-direction="col" '+more+'>'+s+'</div>'
const row=(s,more='')=>'<div data-d-component="row" '+more+'>'+s+'</div>'
const grid=(a,b)=>'<div data-d-component="grid"><div data-d-component="grid-item">'+box(a,'data-d-has-border data-d-align="center"')+'</div><div data-d-component="grid-item">'+box(b,'data-d-has-border data-d-align="center"')+'</div></div>'
const arrow='<svg data-d-component="icon" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2v20m-3 -4l3 4 3 -4"/></svg>'
const svg='<img data-d-component="svg" alt="" src="data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 32" width="300" height="32"><path d="M150 0V10H75V32M150 10H225V32" stroke="gray" fill="none"/></svg>')+'">'
const fork=box('上游步骤','data-d-has-border')+row(arrow,'data-d-justify="center"')+box('第二步','data-d-has-border')+svg+grid('<h2>左侧结果</h2>','<h2>右侧结果</h2>')
const end='data-d-has-width data-d-align="center" style="width:50%"'
const down=row(box(arrow,end),'data-d-justify="end"')+row(box('右支终点',end+' data-d-has-border'),'data-d-justify="end"')
const caption='<div data-d-component="caption">图例说明</div>'
const fill='<div data-d-component="box" style="--smoothing-background-color:#183373">甲</div>'
const line=row(fill+arrow+box('乙'))
const fixture='<main class="thread-scroll-container"><article data-message-author-role="assistant">'+
  '<h1>一、流程示意</h1><p>导语</p>'+box(fork+down,'id="branch"')+
  '<p>正文不并入图中</p>'+box(fork,'id="short"')+
  '<h1>二、对照与图例</h1>'+box(caption+line+caption+line,'id="pair"')+
  box(svg.replace('300 32','300 240')+row(caption),'id="legend"')+
  box((line+row(arrow)).repeat(5)+line,'id="long"')+
  '<h1>三、普通图文</h1>'+box('<div data-d-component="image">'+svg.replace(' data-d-component="svg"','')+'</div>')+
  '<div data-d-component="table" role="table">表格正文</div>'+
  box('<h2>小节标题</h2><p>不属于流程图的内容</p>'+row(caption)+row(arrow))+
  '<div data-d-component="card">'+box(fork)+'<button>切换</button></div></article></main>'
const browser=await chromium.launch({headless:true})
try{
  const page=await browser.newPage({viewport:{width:393,height:852},offline:true})
  page.setDefaultTimeout(3500)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.setContent('<meta name="viewport" content="width=device-width">'+fixture)
  await page.addScriptTag({content:bundle})
  const host=page.locator('#folio-root')
  const hit=act=>host.locator('[data-act="'+act+'"]').click()
  const book=host.locator('.folio-page')
  const gridItems=host.locator('.collection .thumb')
  await hit('toc')
  assert.deepEqual(await host.locator('.outline-name').allTextContents(),['一、流程示意','二、对照与图例','三、普通图文','小节标题'])
  await hit('grid-view')
  assert.equal(await gridItems.locator('.piece.diagram').count(),5)
  assert.equal(await gridItems.locator('.piece.media').count(),1)
  assert.equal(await gridItems.locator('.piece.table').count(),1)
  assert.equal(await gridItems.locator('.piece.card').count(),1)
  assert.equal(await gridItems.locator('.diagram [data-connector]').count()>=2,true)
  const set=await gridItems.locator('.piece.diagram').evaluateAll(items=>items.map(n=>[n.closest('.thumb').dataset.jump,n.dataset.key,n.dataset.diagram]))
  await hit('close-map')
  for(const [i,id] of ['branch','short','pair','legend','long'].entries()){
    const [p,key,kind]=set[i]
    assert.equal(kind,id==='legend'?'illustration':'flow')
    await hit('overview')
    await host.locator('.collection [data-jump="'+p+'"]').click()
    const trigger=book.locator('[data-key="'+key+'"]')
    assert.equal(await trigger.locator('.body').textContent(),await page.locator('#'+id).textContent())
    if(!i){
      assert.equal(await trigger.locator('[data-k="icon"]').count(),2)
      assert.equal(await trigger.locator('[data-k=grid-item]').count(),2)
      assert.equal(await trigger.locator('[data-justify=end] [data-k=box]').count(),2)
      assert.equal(await trigger.locator('[data-justify=end] [data-k=box]').last().evaluate(el=>el.style.width),'50%')
    }
    await trigger.click()
    assert.equal(await page.locator('#'+id+':popover-open').count(),1)
    assert.equal(await page.locator('img:popover-open').count(),0)
    assert.equal(await host.locator('.stage:not([hidden])[inert]').count(),1)
    if(!i)assert.equal(await page.locator('#branch:popover-open').textContent(),'上游步骤第二步左侧结果右侧结果右支终点')
    await hit('resume')
    assert.equal(await book.getAttribute('data-page'),p)
  }
  assert.deepEqual(errors,[])
  console.log('Composite diagrams OK: two branches, right-hand continuation, two parallel rows, legend, tall multi-stage flow, ordinary image/table/card, and chapter exclusions.')
}finally{await browser.close()}
