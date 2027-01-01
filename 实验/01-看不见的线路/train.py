"""第一讲的可重复实验。只依赖 NumPy，不联网。执行 python3 train.py 可复算图中数据。"""
from pathlib import Path
import json
import numpy as np

NAMES = 'ABCDEFGHIJKL'
RING = 'CGKBIFALEHDJ'
N = len(NAMES)
WIDTH = 16
STEPS = 240
SEED = 16  # 在 0 至 29 中选三张投影里标签最容易分开的示例。汇总包含全部种子。
REPEATS = 30


def passengers(seed, size):
    # 只让数据生成器接触线路。每条样本独立，只记录起点与三次变化之后的位置。
    rng = np.random.default_rng(seed)
    order = np.array([NAMES.index(c) for c in RING])
    start = rng.integers(N, size=size)
    jump = rng.choice([-1, 0, 1], size=(size, 3), p=[.25, .50, .25]).sum(axis=1)
    return order[start], order[(start + jump) % N]


def counts(x, y):
    return np.bincount(x*N + y, minlength=N*N).reshape(N, N)


def fit(freq, seed, steps):
    # 两个独立的权重矩阵。输入为单一站点的编号，没有站点间的顺序、方向或距离。
    rng = np.random.default_rng(seed)
    a, b = rng.normal(scale=.09, size=(2, N, WIDTH))
    observed = freq / freq.sum()
    for epoch in range(steps+1):
        logits = a @ b.T
        p = np.exp(logits - logits.max(axis=1, keepdims=True))
        p /= p.sum(axis=1, keepdims=True)
        if epoch == steps:
            return a, p
        # 全批量交叉熵加 L2 正则，使用梯度下降同步更新两组权重。
        residual = p * observed.sum(axis=1, keepdims=True) - observed
        a, b = (a - 1.5*(residual@b + .004*a),
                b - 1.5*(residual.T@a + .004*b))


def measure(a, p, test):
    # 先在原始 16 维空间按欧氏距离选两个最近邻，再拿生成器的真实相邻关系来核对。
    nearest = np.argsort(np.linalg.norm(a[:,None]-a[None,:], axis=2),axis=1)[:,1:3]
    matches = []
    for name, neighbors in zip(NAMES, nearest):
        i = RING.index(name)
        truth = {RING[i-1], RING[(i+1)%N]}
        matches.append(len(truth.intersection(NAMES[k] for k in neighbors)))
    # PCA 只用于展示，拟合与计算命中数时都没有使用二维坐标。
    ac = a - a.mean(axis=0)
    _, s, vt = np.linalg.svd(ac, full_matrices=False)
    xy = ac @ vt[:2].T
    best = p.argmax(axis=1)
    return dict(points=xy.round(7).tolist(), hits=sum(matches),
                top1=int(test[np.arange(N), best].sum()), stay=int(test.trace()),
                stay_choices=int((best==np.arange(N)).sum()), test_size=int(test.sum()),
                nearest=nearest.tolist(), explained=round(float((s[:2]**2).sum()/(s**2).sum()),5),
                bits=round(float(-np.sum(test*np.log2(p))/test.sum()),5))


def trial(seed):
    x, y = passengers(seed, 24000)
    test = counts(*passengers(seed+9000, 12000))
    shuffled = np.random.default_rng(seed+5000).permutation(y)
    train, control = counts(x,y), counts(x,shuffled)
    for axis in [0,1]:
        assert np.array_equal(train.sum(axis=axis), control.sum(axis=axis))
    sets = [('before',train,0), ('after',train,STEPS), ('shuffle',control,STEPS)]
    return {key:measure(*fit(c,seed+1000,t),test) for key,c,t in sets}


if __name__ == '__main__':
    runs = [trial(i) for i in range(REPEATS)]
    archive = dict(stations=NAMES, ring=RING, seed=SEED, steps=STEPS, model=runs[SEED])
    summary = {}
    for key in archive['model']:
        scores = np.array([r[key]['hits'] for r in runs])
        summary[key] = dict(hits=scores.tolist(),mean=round(float(scores.mean()),3),
                            perfect=int(np.sum(scores==2*N)))
        print(key, summary[key])
        info = archive['model'][key]
        xy = np.array(info['points'])
        print('example:',info['hits'],'PCA:',info['explained'],'test bits:',info['bits'])
        print('min spacing / max axis:',np.sort(np.linalg.norm(xy[:,None]-xy[None,:],axis=2))[:,1].min()/np.abs(xy).max())
    # 不显式学习地理位置的对照基线。直接统计每个起点的去向频率，做加半平滑。
    table_losses = []
    for i in range(REPEATS):
        c = counts(*passengers(i, 24000)) + .5
        val = counts(*passengers(i+9000, 12000))
        table_losses.append(float(-(val*np.log2(c/c.sum(axis=1,keepdims=True))).sum()/val.sum()))
    archive['test_bits'] = {k:round(float(np.mean([r[k]['bits'] for r in runs])),5)
                            for k in archive['model']}
    archive['test_bits']['lookup'] = round(float(np.mean(table_losses)),5)
    print(archive['test_bits'])
    archive['top1_check'] = {k:sum(r['after'][k] for r in runs)
                            for k in ['top1','stay','stay_choices','test_size']}
    print(archive['top1_check'])
    archive['summary']=summary
    (Path(__file__).parent/'results.json').write_text(json.dumps(archive,ensure_ascii=False,indent=2)+'\n')
