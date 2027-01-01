const $=id=>document.getElementById(id), all=(s,r=document)=>Array.from(r.querySelectorAll(s))
const data=JSON.parse($('dataset').textContent)
const names=Array.from(data.stations), ring=data.ring
const stationId=c=>names.indexOf(c)
const nth=(name,n)=>ring[(ring.indexOf(name)+n+12)%12]
const pt=(i,r,cx=160,cy=154)=>[cx+r*Math.sin(Math.PI*i/6),cy-r*Math.cos(Math.PI*i/6)]
const indexed=(c,origin)=>(ring.indexOf(c)-ring.indexOf(origin)+12)%12
const txt=(x,y,str,sz,fill,weight=600)=>`<text x="${x}" y="${y}" fill="${fill}" font-size="${sz}" font-weight="${weight}" text-anchor="middle" dy=".35em">${str}</text>`
const circ=(x,y,r,fill,stroke='none',w=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="${w}"/>`
let moment=0, running=false, timer=0, second='7'
function makeRing(){
  const seq=names.map(c=>[c,indexed(c,'A')])
  $('circuit').innerHTML=circ(160,154,108,'none','#567a7c',3)+circ(160,154,99,'none','#31565c')+
    seq.map(([c,i])=>circ(...pt(i,108),5,'#142e33','#9bbeb9',2)+txt(...pt(i,133),c,16,c==='A'?'#ffba78':'#e1ece9')).join('')+
    '<g id="pass-a">'+circ(0,0,8,'#60dbca','#142e33',2)+'</g><g id="pass-b">'+circ(0,0,8,'#ffaa65','#142e33',2)+'</g><g id="mid"></g>'
}
function frame(n){
  moment=n
  const ids=['2',second], paths=ids.map(i=>data.examples[i])
  const pos=paths.map(p=>p[n]), same=pos[0]===pos[1]
  ;['pass-a','pass-b'].forEach((k,i)=>{
    const [x,y]=pt(indexed(pos[i],'A'),108+(same?(i?7:-7):0))
    $(k).style.transform=`translate(${x}px,${y}px)`
  })
  $('mid').innerHTML=txt(160,136,n===0?'起点':n===3?'终点':'第 '+n+' 次',23,'#f5f7f4')+txt(160,171,same?'两人都在 A 站':'两人分别在 A 和 '+pos[1],13,'#b3c8c6',400)
  $('frame').textContent=n+' / 3'
  const label=i=>`<span class="person p${i}">第 ${ids[i]} 位</span>`
  $('logs').innerHTML=paths.map((path,i)=>`<div>${label(i)}<div class="path">${Array.from(path).map((c,k)=>`<b class="${k===n?'now p'+i:''}">${k>n?'·':c}</b>`).join('<i>→</i>')}</div></div>`).join('')
  $('receipts').innerHTML=paths.map((path,i)=>`<div>${label(i)}<b>A → ${n<3?'?':path[3]}</b></div>`).join('')
  $('narrate').textContent=(second==='7'?['两人从同一站出发。','一位留在 A，另一位走到了 F。','第 7 位回到 A，两人再次相遇。','经历不同，却留下完全相同的记录。']:['这次把第 7 位换成第 1 位。','第 1 位从 A 走到了 L。','两人都选择停留。','一条写 A → A，一条写 A → L。只猜 A 能猜对一条。'])[n]
  all('[data-t]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.t)===n))
  $('play').textContent=running?'Ⅱ　暂停':n===3?'↻　重播':n?'▶　继续':'▶　播放'
}
function showScene(el){
  const box=el.getBoundingClientRect()
  if(box.top<70 || box.bottom>innerHeight-5)el.scrollIntoView({block:'center'})
}
$('jump').onclick=()=>{
  pause();second='7';$('other').textContent='换一位乘客 ↻'
  running=true;frame(0);showScene($('film'));run()
}
$('film').addEventListener('click',e=>{if(e.target.closest('button'))showScene($('film'))})
function pause(){clearTimeout(timer);running=false}
function run(){
  timer=setTimeout(()=>{if(!running)return; if(moment===2)pause();frame(moment+1);if(running)run()},1500)
}
$('play').onclick=()=>{if(running){pause();frame(moment);return}running=true;frame(moment===3?0:moment);run()}
all('[data-t]').forEach(b=>b.onclick=()=>{pause();frame(Number(b.dataset.t))})
$('other').onclick=()=>{pause();second=second==='7'?'1':'7';$('other').textContent=second==='1'?'换回第 7 位 ↻':'换一位乘客 ↻';running=true;frame(0);run()}
makeRing();frame(0)
function bars(id,values,chosen,isProb){
  let order=Array.from({length:12},(_,j)=>nth(chosen,j-5))
  let max=Math.max(...values)
  $(id).className='bars'
  $(id).innerHTML=order.map(c=>{
    let v=values[stationId(c)], priority=c===chosen?'prime':nth(c,1)===chosen||nth(c,-1)===chosen?'near':''
    const value=isProb?(v*100).toFixed(1):v
    return `<div class="${priority}" title="${c} · ${value}"><span style="--h:${100*v/max}%"><i>${value}</i></span><b>${c}</b></div>`
  }).join('')
}
bars('countsChart',data.freq[0],'A',false)
let chosen='A', compare=false, mode='after'
function vector(){
  const index=stationId(chosen), m=data.model.after
  const line=key=>{
    const v=data.model[key].v[index]
    return `<div class="vectorrow"><small>${key==='before'?'训练前':'训练后'}　·　${chosen}</small><div class="cells">${v.map((num,i)=>{
      const opacity=.07+Math.min(1,Math.abs(num)/1.05)*.91
      const disp=(num<0?'−':'+')+Math.abs(num).toFixed(3)
      return `<span title="第 ${i+1} 项 · ${num}" style="background:rgba(${num>0?'11,108,101':'187,74,26'},${opacity});color:${opacity>.62?'#fff':'#172f33'}">${disp}</span>`
    }).join('')}</div></div>`
  }
  $('heat').innerHTML=(compare?line('before'):'')+line('after')
  all('.picked').forEach(el=>el.textContent=chosen)
  $('compare').textContent=compare?'收起训练前':'对比训练前'
  $('compare').setAttribute('aria-pressed',compare)
  const probs=m.p[index]
  bars('probs',probs,chosen,true)
  let top=names.slice().sort((a,b)=>probs[stationId(b)]-probs[stationId(a)]).slice(0,3)
  $('rank').innerHTML='只许报一个站，模型报 <strong>'+top[0]+'</strong>。接下来最有可能的是 '+top[1]+' 和 '+top[2]+'。'
}
$('compare').onclick=()=>{compare=!compare;vector()}
const filmstrip=data.timeline
let ix=filmstrip.length-1, playing=false, tick
$('scrub').max=filmstrip.length-1
function stopTraining(){
  playing=false
  clearTimeout(tick)
}
function drawMaps(){
  const m=mode==='shuffle'?data.model.shuffle:filmstrip[ix], i=stationId(chosen)
  $('learn').textContent=playing?'Ⅱ　暂停训练':mode==='snap'?'▶　继续回放':'▶　回放正常训练'
  $('scrub').value=ix
  $('scrub').setAttribute('aria-valuetext','训练第 '+filmstrip[ix].step+' 步')
  $('scrub').disabled=mode==='shuffle'
  $('stepnum').textContent=mode==='shuffle'?'打乱后重训':filmstrip[ix].step+' / 240 步'
  const a=[nth(chosen,-1),nth(chosen,1)], b=m.nearest[i].map(j=>names[j])
  let s=125/Math.max(...m.points.flat().map(Math.abs))
  const xy=m.points.map(([x,y])=>[150+x*s,150-y*s])
  const truth=names.map(c=>pt(indexed(c,'G'),123,150,150))
  function nodes(coords,near,isTrue){
    const minDist=Math.min(...coords.flatMap(([x,y],i)=>coords.map(([u,v],j)=>i===j?1e4:Math.hypot(x-u,y-v))))
    const r=Math.min(14,Math.max(9,minDist*.477))
    return names.map((name,j)=>{
      const [x,y]=coords[j]
      const fill=name===chosen?'#bf481b':near.includes(name)?'#097367':isTrue?'#fffdf9':'#e9ede8'
      const col=name===chosen||near.includes(name)?'white':'#18383d'
      const small=minDist<18
      if(small){
        const focused=name===chosen
        const radius=focused?5:3.5
        return `<g data-node="${name}"><title>查看 ${name} 站</title>${circ(x,y,radius,col==='white'?fill:'#607e80','#fffefa',.8)}${focused?txt(x,y-13,name,14,fill):''}</g>`
      }
      return `<g data-node="${name}"><title>查看 ${name} 站</title>${circ(x,y,r,fill,col==='white'?'none':'#bccdc7')}${txt(x,y,name,Math.min(r*1.55,16),col)}</g>`
    }).join('')
  }
  $('real').innerHTML=circ(150,150,123,'none','#a3b9b4',2)+nodes(truth,a,true)
  $('projected').innerHTML=nodes(xy,b,false)
  $('neighbors1').textContent=chosen+' 的邻站　'+a.join('、')
  $('neighbors2').textContent='最接近 '+chosen+'　'+b.join('、')
  $('maplabel').textContent={before:'随机初始化',after:'正常训练后',snap:'第 '+m.step+' 步',shuffle:'打乱终点重训后'}[mode]+'的投影'
  $('score').innerHTML=`<b>本轮找对 ${m.hits} / 24</b><span>其中 ${chosen} 站找对 ${b.filter(c=>a.includes(c)).length} 个邻站。投影保留了 ${(100*m.explained).toFixed(1)}% 的方差。</span>`
  all('[data-mode]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.mode===mode))
}
function select(c){
  chosen=c
  for(const id of ['station','focusStation'])$(id).value=c
  vector();drawMaps()
}
for(const id of ['station','focusStation']){
  $(id).innerHTML=names.map(c=>'<option>'+c+'</option>').join('')
  $(id).onchange=e=>select(e.target.value)
}
for(const id of ['real','projected'])$(id).onclick=e=>{let g=e.target.closest('[data-node]');if(g)select(g.dataset.node)}
function seek(index){
  ix=index
  mode=ix===0?'before':ix===filmstrip.length-1?'after':'snap'
  if(mode==='after')stopTraining()
  drawMaps()
}
function animateTraining(){
  tick=setTimeout(()=>{
    if(!playing)return
    seek(ix+1)
    if(playing)animateTraining()
  },ix===0?500:85)
}
$('learn').onclick=()=>{
  if(playing){stopTraining();drawMaps();return}
  playing=true
  if(mode!=='snap')seek(0)
  else drawMaps()
  showScene(document.querySelector('.maps'))
  animateTraining()
}
$('scrub').oninput=e=>{stopTraining();seek(Number(e.target.value))}
all('[data-mode]').forEach(el=>el.onclick=()=>{
  stopTraining()
  mode=el.dataset.mode
  ix=mode==='before'?0:filmstrip.length-1
  drawMaps()
})
select('A')

const pages=all('.page')
let active=pages[0]
$('contents').innerHTML=pages.map(section=>{
  let a=section.querySelector('.railname')
  return `<div>${a.outerHTML}${section.querySelector('nav').outerHTML}</div>`
}).join('')
$('index').onclick=()=>$('catalog').showModal()
for(const dlg of all('dialog')){
  dlg.querySelector('.close').onclick=()=>dlg.close()
  dlg.onclick=e=>{if(e.target===dlg || e.target.closest('a'))dlg.close()}
}
all('.zoom').forEach(btn=>btn.onclick=()=>{
  const img=btn.querySelector('img'), dlg=$('lightbox'), out=dlg.querySelector('img')
  $('imageName').textContent=img.alt
  out.src=img.src;out.alt=img.alt
  out.style.width=img.naturalWidth>2000?'2200px':'1350px'
  dlg.showModal();dlg.querySelector('.spread').scrollLeft=0
})
function mark(){
  let found=all('article h2, .methods',active).filter(h=>h.getBoundingClientRect().top<=144).pop()
  if(innerHeight+scrollY>=document.documentElement.scrollHeight-2)found=all('article h2, .methods',active).pop()
  all('aside nav a',active).forEach(a=>a.classList.toggle('selected',Boolean(found) && a.hash==='#'+found.id))
  $('progress').style.width=Math.min(100,100*scrollY/Math.max(1,document.documentElement.scrollHeight-innerHeight))+'%'
}
function go(){
  const target=$(location.hash.slice(1))||$('intro')
  active=target.closest('.page')||pages[0]
  if(playing){stopTraining();drawMaps()}
  if(active!==pages[0]&&running){pause();frame(moment)}
  pages.forEach(p=>p.hidden=p!==active)
  document.title=active.querySelector('h1').textContent+' · 学习手记'
  all('.tabs a').forEach(a=>a.classList.toggle('current',a.hash==='#'+active.dataset.page))
  if(target.id==='method')target.open=true
  if(target.matches('h1'))window.scrollTo(0,0)
  else target.scrollIntoView({block:'start'})
  mark()
}
addEventListener('hashchange',go)
document.addEventListener('click',ev=>{
  const a=ev.target.closest('a[href^="#"]')
  if(a && a.hash===location.hash){ev.preventDefault();go()}
})
addEventListener('scroll',mark,{passive:true})
addEventListener('resize',mark)
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing){stopTraining();drawMaps()}if(document.hidden&&running){pause();frame(moment)}})
go()
