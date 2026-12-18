# Test of the yud/vav pass in frank_lexicon.py (18 Dec): which words it links that the earlier passes did not.
import os,sys,json,csv
os.environ.setdefault('PRIVATE_DIR','/home/user/Guemara-private')
sys.path.insert(0,'/home/user/guemara-words/scripts')
import frank_lexicon as F
P='/home/user/Guemara-private/'
conf=[e for e in F.INDEX if e.get('agree')]
byF,byS,byB,byC,byY={},{},{},{},{}
for e in conf:
    for f in F.forms(e['head']):
        byF.setdefault(F.dag(f),[]).append(e); byS.setdefault(F.snd(f),[]).append(e); byB.setdefault(F.bare(f),[]).append(e)
        byC.setdefault(F.cons(f),[]).append((f,e)); byY.setdefault(F.noyv(f),[]).append(e)
def old(t):
    d=F.dag(t)
    if byF.get(d) or byS.get(F.snd(t)) or byB.get(F.bare(t)): return True
    return any(x and byF.get(x) for x in (F.strip_prefix(t,1),F.strip_prefix(t,2)))
def new(t):
    if len(F.cons(t).replace(' ','').replace('י','').replace('ו',''))>=3 and byY.get(F.noyv(t)): return byY[F.noyv(t)]
    for x in ():
        if x and len(F.cons(x).replace(' ','').replace('י','').replace('ו',''))>=3 and byY.get(F.noyv(x)): return byY[F.noyv(x)]
    return None
W=[(str(w['n']),w['he']) for w in json.load(open('/home/user/guemara-words/src/data/lexique-500.json'))['words']]
W+=[(r['id'],r.get('bavli_form') or r['he']) for r in csv.DictReader(open(P+'additions/candidates-178.tsv'),delimiter='\t')]
W+=[(o['id'],o['search']) for o in json.load(open(P+'options/new-senses.json'))]
n=0
for i,he in W:
    t=F.vf(he.replace('?','').replace('!',''))
    if old(t): continue
    L=new(t)
    if L: n+=1; print(i,he,'->',' / '.join(sorted({f"{e['head']} (p.{e['page']})" for e in L}))[:160])
print('found only by the yud/vav pass:',n,'of',len(W))
