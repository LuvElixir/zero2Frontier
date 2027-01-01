"""以七个星期名为对象，枚举所有直线排列，验证同一距离规则在直线和正七边形上的结果。"""
from collections import Counter
from itertools import combinations, permutations
from math import cos, dist, pi, sin
import json
from pathlib import Path

days = tuple("一二三四五六日")
pairs = set(combinations(days, 2))
adjacent = {p for p in pairs if abs(days.index(p[0])-days.index(p[1])) in (1, 6)}


def evaluate(coords):
    predicted = {p for p in pairs if dist(coords[p[0]], coords[p[1]]) <= 1 + 1e-9}
    return dict(found=len(adjacent & predicted), missed=len(adjacent - predicted),
                false_alarms=len(predicted - adjacent), correct=len(pairs - (adjacent ^ predicted)))


def measure():
    line = lambda order: {d: (i, 0) for i, d in enumerate(order)}
    radius = 1 / (2 * sin(pi / len(days)))  # 让正七边形每条边的长度为一格
    circle = {d: (radius * cos(2*pi*i/7), radius * sin(2*pi*i/7)) for i, d in enumerate(days)}
    tally = Counter(evaluate(line(order))['found'] for order in permutations(days))
    result = dict(positive=len(adjacent), negative=len(pairs - adjacent),
                  ordinary_line=evaluate(line(days)), regular_heptagon=evaluate(circle),
                  line_orders=sum(tally.values()), hits_to_order_count=dict(sorted(tally.items())))
    assert result['positive']==7 and result['negative']==14
    assert result['line_orders']==5040 and max(tally)==6 and tally[6]==14
    assert result['regular_heptagon']['correct']==21
    return result


if __name__ == '__main__':
    output = json.dumps(measure(), indent=2, ensure_ascii=False) + '\n'
    (Path(__file__).parent / 'week.json').write_text(output, encoding='utf-8')
    print(output, end='')
