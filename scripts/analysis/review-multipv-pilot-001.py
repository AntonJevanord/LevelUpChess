"""Reproduce arithmetic from the first uploaded MultiPV Markdown report."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import statistics

ROOT = Path(__file__).resolve().parents[2]
PREFIX = ROOT / 'experiments/puzzles/results/multipv-pilot-001'
manifest_bytes = Path(str(PREFIX) + '.sources.json').read_bytes()
manifest = json.loads(manifest_bytes)
assert manifest['format'] == 'levelup-multipv-pilot-upload-sources-001'
receipt, = manifest['sources']
assert Path(receipt['file']).name == receipt['file']
raw = (PREFIX.parent / receipt['file']).read_bytes()
assert len(raw) == receipt['rawBytes']
assert hashlib.sha256(raw).hexdigest() == receipt['rawSha256']
text = raw.decode()
arms, rows = {}, []
for line in text.splitlines():
    columns = [part.strip() for part in line.strip('|').split('|')]
    if len(columns) == 5 and columns[0] in ['MultiPV 1', 'MultiPV 3']:
        arm = int(columns[0].split()[-1])
        assert arm not in arms
        arms[arm] = dict(completed=int(columns[1]), seconds=float(columns[2]),
                         coherentDepths=int(columns[3]), nominations=int(columns[4]))
    if len(columns) == 7 and columns[2] in ['1', '3']:
        name, cohort, arm, depth, move, gap, context = columns
        rows.append(dict(position=name, cohort=cohort, multipv=int(arm),
                         depth=int(depth), move=move,
                         gap=int(gap) if gap.lstrip('-').isdigit() else gap,
                         context=context))
assert set(arms) == {1, 3}
one, three = ([row for row in rows if row['multipv'] == arm] for arm in [1, 3])
assert len(one) == len(three) == 24
assert len({row['position'] for row in one}) == 24
assert all(a['position'] == b['position'] and a['cohort'] == b['cohort'] for a, b in zip(one, three))
assert all(arms[arm]['completed'] == arms[arm]['coherentDepths'] == 24 for arm in [1, 3])
assert re.search(r'48/48 searches completed; 24 matched positions', text)
drops = [a['depth'] - b['depth'] for a, b in zip(one, three)]
gaps = [row['gap'] for row in three if isinstance(row['gap'], int)]
result = dict(format='levelup-multipv-markdown-review-001', reviewedOn='2026-12-08',
    scope='Uploaded Markdown arithmetic only; no owner, actual node budget, source-root binding, raw-line or proof validation.',
    manifestSha256LF=hashlib.sha256(manifest_bytes.replace(b'\r\n', b'\n')).hexdigest(),
    implementationSha256LF=hashlib.sha256(Path(__file__).read_bytes().replace(b'\r\n', b'\n')).hexdigest(),
    arms=arms, totalSearchSeconds=sum(a['seconds'] for a in arms.values()),
    secondsDifference=arms[3]['seconds']-arms[1]['seconds'],
    timeRatioThreeToOne=arms[3]['seconds']/arms[1]['seconds'],
    depths={str(arm): dict(mean=statistics.mean(r['depth'] for r in selected),
            median=statistics.median(r['depth'] for r in selected),
            minimum=min(r['depth'] for r in selected), maximum=max(r['depth'] for r in selected))
            for arm, selected in [(1, one), (3, three)]},
    depthDrop=dict(mean=statistics.mean(drops), histogram=dict(sorted(Counter(drops).items()))),
    sameBestMove=sum(a['move'] == b['move'] for a, b in zip(one, three)),
    numericGaps=len(gaps), medianGap=statistics.median(gaps), zeroGaps=gaps.count(0),
    withheldGaps=dict(Counter(r['gap'] for r in three if isinstance(r['gap'], str))),
    gapThresholdCandidates=[r for r in three if isinstance(r['gap'], int) and r['gap'] >= 100],
    cohorts=dict(Counter(r['cohort'] for r in three)),
    contexts=dict(Counter(r['context'] for r in three)), rows=rows)
assert len(result['gapThresholdCandidates']) == arms[3]['nominations'] == 2
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check', action='store_true')
args = parser.parse_args()
output = Path(str(PREFIX) + '.review.json')
encoded = (json.dumps(result, indent=2) + '\n').encode()
if args.check:
    assert output.read_bytes().replace(b'\r\n', b'\n') == encoded, 'Derived review changed'
else:
    output.write_bytes(encoded)
print(('Checked' if args.check else 'Wrote') + ' 24 matched positions and reported arm costs; no searches.')
