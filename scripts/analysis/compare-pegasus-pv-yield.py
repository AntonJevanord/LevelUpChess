#!/usr/bin/env python3
"""Scoped read-only comparison of retained Pegasus study artifacts."""
from pathlib import Path
from collections import Counter
import argparse, gzip, json, hashlib, statistics
ROOT = Path(__file__).resolve().parents[2]
D = ROOT/'experiments/puzzles/results'
receipts = []
def read(n):
 raw=(D/n).read_bytes()
 normalized=raw.replace(b'\r\n',b'\n')
 receipts.append({'file':str((D/n).relative_to(ROOT)), 'sha256LF':hashlib.sha256(normalized).hexdigest()})
 return json.loads(raw)
old = read('pegasus-short-pv-001.review.json')
old_pack = read('pegasus-short-pv-001.puzzles.json')['puzzles']
mid = read('pegasus-expanded-progress-001.review.json')
new = read('pegasus-expanded-progress-002.review.json')
new_pack = read('pegasus-expanded-progress-002.puzzles.json')['puzzles']
cohorts = [(f'equal-{s}',8) for s in (4,8,12,16,20)] + [(f'mixed-{s}-20',16) for s in (4,8,12,16)]
cohort = lambda p: p['provenance']['gameId'].split('_')[0]
canon = lambda p: json.dumps([p['variant'],p['initialFen'],p['initialMoves'],p['fen']],separators=(',',':'))
def pack_stats(pack):
 return {'puzzles':len(pack),'goals':dict(Counter(p['goal']['moves'] for p in pack)),
  'exclusive':sum(p['relevance']['classification']=='exclusive' for p in pack),
  'recorded':sum(not p['provenance'].get('continuation') for p in pack),
  'pv':sum(bool(p['provenance'].get('continuation')) for p in pack),
  'sourceGames':len({p['provenance']['gameId'] for p in pack})}
rows=[]
for label,count in cohorts:
 a=[p for p in old_pack if cohort(p)==label]; b=[p for p in new_pack if cohort(p)==label]
 rows.append({'cohort':label,'sourceGamesAvailable':count,'oldExports':len(a),'newExports':len(b),
 'oldGamesWithExports':len({p['provenance']['gameId'] for p in a}),
 'newGamesWithExports':len({p['provenance']['gameId'] for p in b}),
 'newExportsPerSourceGame':len(b)/count,'newExclusive':sum(p['relevance']['classification']=='exclusive' for p in b),
 'newGoals':dict(Counter(p['goal']['moves'] for p in b)),
 'newRecorded':sum(not p['provenance'].get('continuation') for p in b),
 'newPV':sum(bool(p['provenance'].get('continuation')) for p in b)})
a=mid['reportedProgress']; b=new['reportedProgress']
delta={'extraPVExamined':b['pvExamined']-a['pvExamined'],
 'extraVerifiedBank':b['bankContinuation']-a['bankContinuation'],
 'extraExports':b['exported']-a['exported'],
 'extraMainProofSeconds':b['mainProofSeconds']-a['mainProofSeconds'],
 'extraMainProofVisits':b['mainProofVisits']-a['mainProofVisits'],
 'newSourceGamesWithExports':new['replay']['summary']['sourceGames']-mid['replay']['summary']['sourceGames']}
delta.update(bankPerMainProofHour=delta['extraVerifiedBank']/(delta['extraMainProofSeconds']/3600),
 exportsPerMainProofHour=delta['extraExports']/(delta['extraMainProofSeconds']/3600))
limits=[]
for cap in (10000,50000,100000,250000,500000,1000000):
 main=[p for p in new_pack if p['provenance']['proof']['nodes']<=cap]
 both=[p for p in main if p.get('relevance',{}).get('proof',{}).get('nodes',0)<=cap]
 limits.append({'visits':cap,'mainProofsFit':len(main),'mainAndRelevanceProofsFit':len(both),
 'exclusiveFit':sum(p['relevance']['classification']=='exclusive' for p in both)})
# The old bank can be audited by cohort; latest bank cannot be reconstructed
# from an exported pack and Markdown alone.
old_decisions=[]
raw_journal=(D/'pegasus-short-pv-001.candidates.jsonl.gz').read_bytes()
receipts.append({'file':'experiments/puzzles/results/pegasus-short-pv-001.candidates.jsonl.gz','sha256':hashlib.sha256(raw_journal).hexdigest()})
with gzip.open(D/'pegasus-short-pv-001.candidates.jsonl.gz','rt') as stream:
 for line in stream:
  if line.strip():old_decisions.append(json.loads(line))
old_bank_cohorts=[]
for label,_ in cohorts:
 rr=[r for r in old_decisions if r['provenance']['gameId'].split('_')[0]==label]
 bb=[r for r in rr if r['status']=='verified']
 old_bank_cohorts.append({'cohort':label,'candidates':len(rr),'bank':len(bb),
  'mainProofSeconds':sum(r.get('proof',{}).get('elapsedMs',0) for r in rr)/1000})
old_seconds=(old['recorded']['mainProofMs']+old['pv']['mainProofMs'])/1000
result={'format':'levelup-pegasus-pv-yield-comparison-001', 'reviewedOn':'2026-12-08', 'inputs':receipts,
 'scope':'Archived numerical comparison. No engine searches or source changes.',
 'shortStudy':{'roots':old['recorded']['candidates'],'pvCandidates':old['pv']['candidates'],
  'bank':old['bank']['puzzles'],'bankGoals':old['bank']['solverMoves'],
  'recordedBank':old['recorded']['verified'],'pvBank':old['pv']['verified'],
  'mainProofSeconds':old_seconds,'mainProofVisits':old['recorded']['proofVisits']+old['pv']['proofVisits'],
  'settings':old['settings'],'pack':pack_stats(old_pack),'bankByCohort':old_bank_cohorts},
 'expandedStudy':{'reportedProgress':b,'pack':pack_stats(new_pack),'settingsVerifiedFromReport':{'minMoves':2,'maxMoves':5,'proofNodes':1000000,'proofMs':0}},
 'expandedLaterPVIncrement':delta,'cohorts':rows,
 'oldToNewRatios':{'bank':b['bankRecorded']+b['bankContinuation'],
  'bankFactor':(b['bankRecorded']+b['bankContinuation'])/old['bank']['puzzles'],
  'exportFactor':len(new_pack)/len(old_pack),'mainProofSecondsFactor':b['mainProofSeconds']/old_seconds},
 'oldToNewOverlap':{'exactIDs':sum(p['id'] in {q['id'] for q in old_pack} for p in new_pack),
  'exactFullHistoryRoots':sum(canon(p) in {canon(q) for q in old_pack} for p in new_pack)},
 'acceptedPackNodeFits':limits,
 'largestAcceptedMainProof':max(p['provenance']['proof']['nodes'] for p in new_pack),
 'medianAcceptedMainProof':statistics.median(p['provenance']['proof']['nodes'] for p in new_pack),
 'acceptedProofByGoal':{str(g):{'count':len(xs),'min':min(xs),'median':statistics.median(xs),'max':max(xs),'total':sum(xs)} for g in (2,3,4) for xs in [[p['provenance']['proof']['nodes'] for p in new_pack if p['goal']['moves']==g]]},
 'limits':[
  'Old versus new also changes root sampling, goal lengths, verifier policy, proof visit/time limits and export mixture; it does not isolate PV settings.',
  'Latest owner/candidate journal and nonexported bank are absent, preventing full per-cohort bank, rejection, proof-time or marginal-family audits.',
  'Time means recorded main-proof wall durations summed, excluding screening, relevance and overhead; concurrent laptop balance work is not controlled.',
  'Cohort export counts are affected by parent/mixture selection and clustered source games, not independent puzzle quality or calibrated success rates.',
  'Node-fit counts are retrospective accepted proof receipts, not a replay of lower caps or prediction of recomputed bank/export size.'
 ]}
result['mainLimitVisitLowerBound']={'limitDecisions':b['decisions']['proof-node-limit'],'reportedCap':1000000,'minimumVisits':b['decisions']['proof-node-limit']*1000000,'fractionOfMainVisits':b['decisions']['proof-node-limit']*1000000/b['mainProofVisits'],'scope':'Lower bound from reported limit counts; not a wall-time fraction.'}
result['implementationSha256LF']=hashlib.sha256(Path(__file__).read_bytes().replace(b'\r\n',b'\n')).hexdigest()
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--check',action='store_true')
args=parser.parse_args()
output=D/'pegasus-pv-cost-001.review.json'
encoded=(json.dumps(result,indent=2)+'\n').encode()
if args.check:
 assert output.read_bytes().replace(b'\r\n',b'\n')==encoded, 'Derived comparison changed'
else:
 output.write_bytes(encoded)
print(('Checked' if args.check else 'Wrote')+' matched PV increment, 9 source cohorts and accepted-proof cap fits. No searches.')
