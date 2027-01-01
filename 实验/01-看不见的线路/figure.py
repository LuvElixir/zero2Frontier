"""渲染实验笔记中的静态比较图。只读训练结果，每幅投影等比缩放。"""
from pathlib import Path
import json

here = Path(__file__).parent
data = json.loads((here / 'results.json').read_text())
svg = ['<svg xmlns="http://www.w3.org/2000/svg" width="990" height="390" viewBox="0 0 990 390" font-family="PingFang SC,Microsoft YaHei,Arial,sans-serif" text-anchor="middle" fill="#143c38">',
       '<title>同一组 12 个站的内部表示，原始记录训练后才出现环状结构。无线路连线。</title>',
       '<rect width="990" height="390" fill="#f5f8f5" rx="16"/>']
for index,(k,name) in enumerate([('before','训练前'), ('after','用原始记录训练'), ('shuffle','打乱终点再训练')]):
    entry = data['model'][k]
    col = index*330+165
    if index:
        svg.append(f'<path d="M {330*index} 24 v 340" stroke="#d3dfdc"/>')
    svg.append(f'<text x="{col}" y="37" font-size="20" font-weight="600">{name}</text>')
    pts = entry['points']
    a,b = zip(*pts)
    scale = 244 / max(max(a)-min(a),max(b)-min(b))
    for ch,(x,y) in zip(data['stations'],pts):
        xx = col+(x-(min(a)+max(a))/2)*scale
        yy = 193-(y-(min(b)+max(b))/2)*scale
        color = '#07634d' if ch=='A' else '#dfebe7'
        ink = '#fff' if ch=='A' else '#143c38'
        svg.append(f'<circle cx="{xx:.3f}" cy="{yy:.3f}" r="9.8" fill="{color}"/><text x="{xx:.3f}" y="{yy+4.6:.3f}" font-size="13" font-weight="600" fill="{ink}">{ch}</text>')
    avg = data['summary'][k]['mean']
    svg.append(f'<text x="{col}" y="361" font-size="16" fill="#3a5c55">30 次平均命中 {avg:.1f} / 24</text>')
svg.append('</svg>')
(here / '站点投影.svg').write_text('\n'.join(svg)+'\n')
