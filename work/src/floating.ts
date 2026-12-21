type Drag={id:number;x:number;y:number;left:number;top:number;compact:boolean;height:number}

// No changes to page geometry when a note opens. Its handle either repositions
// the desktop window or changes the height of a bottom sheet.
export class FloatingNote{
  private moving?:Drag
  private pinned=false
  constructor(private panel:HTMLElement,private head:HTMLElement,close:()=>void){
    head.addEventListener('pointerdown',e=>{
      if(e.button||!e.isPrimary||(e.target as Element).closest('button')||panel.classList.contains('enlarged'))return
      const r=panel.getBoundingClientRect()
      this.moving={id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,compact:this.compact,height:r.height}
      head.setPointerCapture(e.pointerId)
    })
    head.addEventListener('pointermove',e=>{
      const m=this.moving
      if(!m||e.pointerId!==m.id)return
      const dx=e.clientX-m.x,dy=e.clientY-m.y
      if(Math.abs(dx)+Math.abs(dy)<4)return
      e.preventDefault();panel.classList.add('moving')
      if(m.compact)this.height(m.height-dy)
      else this.move(m.left+dx,m.top+dy)
    })
    const end=(e:PointerEvent)=>{
      const m=this.moving
      if(!m||e.pointerId!==m.id)return
      this.moving=undefined
      panel.classList.remove('moving')
      if(m.compact){
        const dy=e.clientY-m.y
        if(e.type!=='pointerup')this.height(m.height)
        else if(dy>90&&dy>m.height*.4)close()
        else if(Math.abs(dy)>8)this.height(innerHeight*(dy<0?.88:.53))
      }
    }
    head.addEventListener('pointerup',end)
    head.addEventListener('pointercancel',end)
    head.addEventListener('lostpointercapture',end)
    head.addEventListener('dblclick',e=>{
      if(!(e.target as Element).closest('button'))this.reset()
    })
  }
  private get compact(){return this.panel.classList.contains('compact')}
  private height(h:number){this.panel.style.height=Math.min(innerHeight*.91,Math.max(Math.min(210,innerHeight*.65),h))+'px'}
  private move(x:number,y:number){
    const p=this.panel
    this.pinned=true
    const left=Math.max(8,Math.min(x,innerWidth-p.offsetWidth-8))
    const top=Math.max(8,Math.min(y,innerHeight-p.offsetHeight-8))
    Object.assign(p.style,{left:left+'px',top:top+'px',right:'auto',transform:'none'})
  }
  resize(room:number){
    const compact=room<326||innerWidth<620
    if(compact!==this.compact){this.reset();this.panel.classList.toggle('compact',compact)}
    if(this.panel.hidden)return
    if(this.pinned&&!compact){
      const r=this.panel.getBoundingClientRect()
      this.move(r.left,r.top)
    }
  }
  reset(){
    this.moving=undefined;this.pinned=false
    this.panel.classList.remove('moving')
    Object.assign(this.panel.style,{left:'',top:'',right:'',height:'',transform:''})
  }
}
