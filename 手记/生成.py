"""本地编译。python3 -B 手记/生成.py，需 numpy、markdown-it-py、beautifulsoup4。"""
from pathlib import Path
import sys, base64, json, re
import numpy as np
from bs4 import BeautifulSoup
from markdown_it import MarkdownIt

here = Path(__file__).resolve().parent
root = here.parent
lab = root / '实验/01-看不见的线路'
sys.path.insert(0, str(lab))
import train as t

def load(path):
    return path.read_text(encoding="utf-8")

def dataurl(path):
    mime={'.png':'image/png','.svg':'image/svg+xml','.py':'text/plain;charset=utf-8','.json':'application/json'}[path.suffix]
    return 'data:'+mime+';base64,'+base64.b64encode(path.read_bytes()).decode()

D = json.loads(load(lab/'results.json'))
seed = D['seed']
replicate=t.trial(seed)
for k,run in replicate.items():
    assert run['nearest']==D['model'][k]['nearest']
    assert np.allclose(np.abs(run['points']),np.abs(D['model'][k]['points']),atol=1e-5)
x,y = t.passengers(seed,24000)
rng = np.random.default_rng(seed)
start = rng.integers(t.N, size=len(x))
moves = rng.choice([-1,0,1],size=(len(x),3),p=[.25,.5,.25])
paths = (start[:,None]+np.cumsum(np.c_[np.zeros(len(x),int),moves],axis=1))%t.N
order = np.array([t.NAMES.index(c) for c in t.RING])
assert np.array_equal(x,order[paths[:,0]]) and np.array_equal(y,order[paths[:,-1]])
assert ((x==0)&(y==0)).sum()==657 and ((x==0)&(moves==0).all(1)).sum()==257
D['examples'] = {str(k):''.join(t.RING[i] for i in paths[k-1]) for k in [2,7,1]}
assert D['examples']=={'2':'AAAA','7':'AFAA','1':'ALLL'}
freq=t.counts(x,y)
D['freq']=freq.tolist()
assert freq[0].sum()==2007
from 训练回放 import playback
D['timeline']=playback(t,freq,seed)
# 与已归档投影采用相同的轴正方向。
current=np.array(D['timeline'][-1]['points'])
stored=np.array(D['model']['after']['points'])
sign=np.sign(np.sum(current*stored,axis=0))
for state in D['timeline']:
    state['points']=(np.array(state['points'])*sign).tolist()
assert np.allclose(D['timeline'][-1]['points'],stored,atol=1e-5)
shuf=t.counts(x,np.random.default_rng(seed+5000).permutation(y))
for key,table,steps in [('before',freq,0),('after',freq,t.STEPS),('shuffle',shuf,t.STEPS)]:
    a,p=t.fit(table,seed+1000,steps)
    D['model'][key].update(v=a.round(7).tolist(), p=p.round(9).tolist(), distances=np.linalg.norm(a[:,None]-a[None,:],axis=2).round(5).tolist())

from urllib.parse import unquote
from html import escape
from bs4 import Comment
from collections import Counter

week=root/'实验/02-一周从哪天开始'
sys.path.insert(0,str(week))
from check_week import measure
assert json.loads(json.dumps(measure()))==json.loads(load(week/'week.json'))
public='--public' in sys.argv or not (here/'对话轨迹.md').exists()
journal='课堂讨论' if public else '对话轨迹'
library={
    'intro':('看不见的线路',lab/'第一讲.md','第一讲　 /　模型怎样学到东西'),
    'week':('一周从哪天开始？',week/'第二讲.md','第二讲　 /　表征与计算'),
    'principles':('八条原理',root/'AI的八条基本原理.md','全貌　 /　第一版'),
    'journal':(journal,here/(journal+'.md'),'学习档案　 /　'+journal),
    'design':('学习设计',root/'学习设计.md','学习档案　 /　目标与方法'),
    'original':('第一讲初稿',here/'第一讲初稿.md','初稿　 /　保留原貌')
}
if not public:
    library['rules']=('学习约定',root/'学习约定.md','学习档案　 /　共同维护')
sections={
    'intro': [('trip','两名乘客'),('trace','记录丢了什么'),('representation','表征长什么样'),
              ('check','和原线路核对'),('paper','时空的表征'),('meaning','理解与感受'),('method','实验备查')],
    'week': [('order','移动起点'),('layout','信息和难度'),('mapping','映射与表征'),
             ('dates-evidence','还原日期'),('week-research','模型里的星期')]
}
links={path.resolve():'#'+k for k,(_,path,_) in library.items()}
md=MarkdownIt('commonmark',{'html':True}).enable('table')
parts={}
for filename in ('互动.html','星期.html'):
    tokens=re.split(r'<!-- (\w+) -->',load(here/filename))
    parts.update(dict(zip(tokens[1::2],tokens[2::2])))
assets={f.resolve() for f in [lab/'train.py',lab/'results.json',lab/'figure.py',lab/'站点投影.svg',
        lab/'world_and_us_main.png',lab/'time_scatter_main.png',week/'gpt2nonlinears.png',week/'week.json',week/'check_week.py']}

def doc(path,key):
    soup=BeautifulSoup(md.render(load(path)),'html.parser')
    for a in soup.find_all('a'):
        href=unquote(a['href'])
        if href.startswith(('http:','https:')):
            a['target']='_blank'
            a['rel']='noopener noreferrer'
        elif not href.startswith('#'):
            dest=(path.parent/href).resolve()
            if dest in links:
                a['href']=links[dest]
            else:
                assert dest in assets, dest
                a['href']=dataurl(dest)
                a['download']=dest.name
    for img in soup.find_all('img'):
        dest=(path.parent/unquote(img['src'])).resolve()
        assert dest in assets, dest
        if key=='intro' and dest.name=='站点投影.svg':
            img.parent.replace_with(Comment(' maps '))
            continue
        img['src']=dataurl(dest)
        if dest.suffix=='.png':
            box=soup.new_tag('figure',attrs={'class':'source'})
            btn=soup.new_tag('button',attrs={'class':'zoom','type':'button','aria-label':'放大'+img['alt']})
            parent=img.parent
            btn.append(img.extract())
            hint=soup.new_tag('span')
            hint.string='放大原图 ↗'
            btn.append(hint)
            box.append(btn)
            parent.replace_with(box)
    for table in soup.find_all('table'):
        table.wrap(soup.new_tag('div',attrs={'class':'tablewrap','tabindex':'0'}))
    header=soup.find('h1')
    header['id']=key
    toc=[]
    for ix,h in enumerate(soup.find_all('h2')):
        title=h.get_text().split('　')[-1]
        if key in sections:
            h['id'],short=sections[key][ix]
        else:
            h['id']=key+'-'+str(ix+1)
            short=title
        toc.append((h['id'],short))
        if key in sections and h['id']!='method':
            h.string=title
            h.insert(0,soup.new_tag('b'))
            h.b.string=f'{ix+1:02}'
    if key in sections:
        assert len(toc)==len(sections[key])
        header.find_next_sibling('p')['class']='lead'
    if key=='intro':
        jump=soup.new_tag('button',attrs={'id':'jump','type':'button'})
        jump.string='▶　看两位乘客的旅程'
        header.find_next_sibling('p').insert_after(jump)
        start = soup.find(id='method')
        data=soup.new_tag('details',attrs={'id':'method','class':'methods'})
        cap=soup.new_tag('summary')
        cap.string='实验备查与数据下载'
        data.append(cap)
        for el in list(start.next_siblings):data.append(el.extract())
        start.replace_with(data)
    if key=='original':
        tag=soup.new_tag('p',attrs={'class':'notice'})
        tag.string='这里保留初稿，供回看解释如何改变。最新讲解和动画请看第一讲。'
        header.insert_after(tag)
    html=re.sub(r'<!-- (\w+) -->',lambda match:parts[match.group(1)],str(soup))
    assert '<!--' not in html
    return html,toc

def page(key,label,path,kicker):
    html,toc=doc(path,key)
    nav=''.join(f'<a href="#{anchor}"><i>{i+1:02}</i>{escape(text)}</a>' for i,(anchor,text) in enumerate(toc))
    files=''.join(f'<a href="#{k}">{library[k][0]}</a>' for k in ('design','rules','original') if k in library)
    nextlink={'intro':'week','week':'journal','journal':'design'}.get(key,'week')
    nexttitle='第二讲 · 一周从哪天开始？' if nextlink=='week' else library[nextlink][0]
    foot=f'<a href="#intro">回到第一讲 ↑</a><a href="#{nextlink}">{nexttitle} →</a>'
    hidden='' if key=='intro' else ' hidden'
    return f'''<section class="page" data-page="{key}"{hidden}>
    <aside><div class="rail"><a class="railname" href="#{key}">{label}</a><nav aria-label="{label}目录">{nav}</nav>
    <div class="files"><span>资料夹</span>{files}</div></div></aside>
    <article><div class="kicker"><span>{kicker}</span><time>2027.01.02</time></div>{html}<footer>{foot}</footer></article></section>'''

pages=''.join(page(key,*v) for key,v in library.items())
output=(load(here/'框架.html').replace('@@STYLE@@',load(here/'阅读.css')).replace('@@JOURNAL@@',journal)
        .replace('@@PAGES@@',pages).replace('@@DATA@@',json.dumps(D,ensure_ascii=False,separators=(',',':')))
        .replace('@@SCRIPT@@',load(here/'互动.js')+'\n'+load(here/'星期.js')))
assert '@@' not in output
out=BeautifulSoup(output,'html.parser')
ids=Counter(e['id'] for e in out.select('[id]'))
assert max(ids.values())==1
assert all(a['href'][1:] in ids for a in out.select('a[href^="#"]'))
assert not [e for e in out.select('[src]') if not e['src'].startswith('data:')]
if public:
    assert not any(word in output for word in ['对话轨迹','学习约定','/Users/','第 7 个人被删掉','个人学习档案'])
dest=root/('Zero-to-Frontier.html' if public else '学习手记.html')
dest.write_text(output,encoding='utf-8')
print(dest.name,len(output.encode()),'bytes',len(library),'pages')
