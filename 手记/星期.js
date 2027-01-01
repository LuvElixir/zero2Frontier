;(()=>{
  const weekdays=Array.from('一二三四五六日')
  const field=$('startday'), board=$('weekplot')
  const narrow=matchMedia('(max-width:600px)')
  field.innerHTML=weekdays.map((day,i)=>`<option value="${i}">周${day}</option>`).join('')
  let ringLayout=false
  let points=[],request,previousOrder=''
  function layout(animate){
    cancelAnimationFrame(request)
    const origin=Number(field.value), order=weekdays.map((_,i)=>(i+origin)%7)
    const narrowView=narrow.matches
    const end=order[6]
    const height=narrowView?390:300, radius=narrowView?141:109
    const step=ringLayout?2*radius*Math.sin(Math.PI/7):90
    board.setAttribute('viewBox',`0 0 630 ${height}`)
    const coords=order.map((_,i)=>ringLayout?
      [315+radius*Math.sin(2*Math.PI*i/7),height/2+5-radius*Math.cos(2*Math.PI*i/7)]:
      [45+i*step,height/2])
    const indexed=weekdays.map((_,d)=>coords[order.indexOf(d)])
    const hits=[]
    let wrong=0
    for(let i=0;i<7;i++){
      for(let j=i+1;j<7;j++){
        const distance=Math.hypot(indexed[i][0]-indexed[j][0],indexed[i][1]-indexed[j][1])
        if(distance<=step*(1+1e-8)){
          if(j-i===1||j-i===6)hits.push([i,j])
          else wrong++
        }
      }
    }
    const crack='周'+weekdays[end]+' 和周'+weekdays[origin]
    $('layring').setAttribute('aria-pressed',ringLayout)
    $('layline').setAttribute('aria-pressed',!ringLayout)
    $('weekreport').innerHTML=`<strong>找到 ${hits.length} / 7 对</strong><span>${ringLayout?'七次交接全找到了。换起点也一样。':crack+' 被排在两端，漏掉了这次交接。'}误报 ${wrong} 对。</span>`
    board.setAttribute('aria-label',ringLayout?'七天围成一圈，七对相邻班次全部找出':'一排格子中漏掉了'+crack+'的交接')
    const begin=points.length?points:indexed
    const duration=animate&&previousOrder===order.join('')&&!matchMedia('(prefers-reduced-motion:reduce)').matches?560:0
    previousOrder=order.join('')
    const start=performance.now()
    const nodeRadius=narrowView?38:28
    function draw(now){
      const t=duration?Math.min(1,Math.max(0,(now-start)/duration)):1
      const u=t*t*(3-2*t)
      points=indexed.map(([x,y],i)=>[begin[i][0]*(1-u)+x*u,begin[i][1]*(1-u)+y*u])
      let lines=hits.filter(([i,j])=>t===1||!(i===origin&&j===end||i===end&&j===origin)).map(([i,j])=>`<line x1="${points[i][0]}" y1="${points[i][1]}" x2="${points[j][0]}" y2="${points[j][1]}" stroke="#74cdbf" stroke-width="4"/>`).join('')
      let labels=points.map(([x,y],d)=>{
        const color=!ringLayout&&[origin,end].includes(d)?'#ffb481':'#d7f5eb'
        const name='周'+weekdays[d]
        return circ(x,y,nodeRadius,'#183a3f',color,2)+txt(x,y,name,narrowView?27:18,color,600)
      }).join('')
      if(t===1&&!ringLayout){
        labels+=txt(315,height/2-84,'两端相距六格',narrowView?26:18,'#ffbf92')
        labels+=txt(315,height/2+86,'七个位置之间只有六处相接',narrowView?23:16,'#bdd7d4',400)
      }
      if(t===1&&ringLayout)labels+=txt(315,height/2,'首尾相接',narrowView?28:18,'#e2f5ee')
      board.innerHTML=lines+labels
      if(t<1)request=requestAnimationFrame(draw)
    }
    draw(start)
  }
  $('layline').onclick=()=>{ringLayout=false;layout(true)}
  $('layring').onclick=()=>{ringLayout=true;layout(true)}
  $('rotateweek').onclick=()=>{field.value=String((Number(field.value)+6)%7);layout(false)}
  field.onchange=()=>layout(false)
  narrow.addEventListener('change',()=>layout(false))
  layout(false)
  let revealed=false
  function cards(){
    $('dates').textContent=revealed?'只留星期名':'查看原始日期'
    $('dates').setAttribute('aria-pressed',revealed)
    $('datecards').innerHTML=[8,15].map((d,i)=>`<div class="timecase"><b>${i?'乙':'甲'}</b><span>${revealed?'2024.01.07<br>':''}周日</span><i>→</i><span>${revealed?'2024.01.'+String(d).padStart(2,'0')+'<br>':''}周一</span><strong>${revealed?'相隔 '+(d-7)+' 天':'相隔多久？'}</strong></div>`).join('')
  }
  $('dates').onclick=()=>{revealed=!revealed;cards()}
  cards()
})()
