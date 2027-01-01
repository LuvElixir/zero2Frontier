"""同一轮的各训练时刻。投影视角只参考学出的点云，不读取线路。"""
import numpy as np

def playback(t, freq, seed):
    steps = list(range(0,41)) + list(range(42,81,2)) + list(range(84,121,4)) + list(range(128,241,8))
    out = []
    last = None
    for epoch in reversed(steps):
        a,p = t.fit(freq,seed+1000,epoch)
        report=t.measure(a,p,freq)
        xy = np.array(report['points'])
        if last is not None:
            # 正交 Procrustes 仅对齐平面的整体方向，避免 PCA 轴符号翻转造成跳动。
            u,_,v=np.linalg.svd(xy.T@last)
            aligned=xy@u@v
            assert np.allclose(xy@xy.T,aligned@aligned.T)
            xy=aligned
        last = xy
        out.append(dict(step=epoch,points=xy.round(7).tolist(),hits=report['hits'],
                        nearest=report['nearest'],explained=report['explained']))
    return out[::-1]
