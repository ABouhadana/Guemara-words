import csv, json, os, sys
sys.path.insert(0,'.'); from sect import *
OUT='/home/claude/guemara-words/public/data/crops/artscroll'
os.makedirs(f'{OUT}/pages',exist_ok=True)
SEC_W=1600; PAGE_W=1400
rows=sorted([r for r in csv.DictReader(open('index.csv')) if r['status']=='placed'], key=lambda r:r['ref'].split(':')[0])
import sect as S
last=None
res={}; flags=[]; seams=[]; pages_done={}
def page_file(ref,k,pgs):
    a=ref.split(':')[0].replace(' ','-')
    key=(a,k)
    if key not in pages_done:
        p=pgs[k]; bb=page_bottom(p); img=Image.fromarray(p[TOP:bb])
        img=img.resize((PAGE_W,round(img.height*PAGE_W/img.width)),Image.LANCZOS)
        name=f'pages/{a}-{k+1}.jpg'; img.save(f'{OUT}/{name}',quality=72,optimize=True)
        pages_done[key]={'file':f'crops/artscroll/{name}','w':img.width,'h':img.height,'top':TOP,'bottom':bb}
    return pages_done[key]
for r in rows:
    a0=r['ref'].split(':')[0]
    if a0!=last or len(S._cache)>3: S._cache.clear(); last=a0
    c=r['card']; pgs=pages(r['ref'])
    try: i=card(r)
    except Exception as e: flags.append((c,r['ref'],'not found on the page: '+str(e))); continue
    if i['match']<0.9: flags.append((c,r['ref'],f"weak match {i['match']}")); continue
    pgs=i['pgs']
    sec,whole,note=section_views(i,pgs)
    k=i['page']; shown=([k-1] if 'previous' in note else [])+[k]+([k+1] if 'next' in note else [])
    im=Image.fromarray(sec); im=im.resize((SEC_W,round(im.height*SEC_W/im.width)),Image.LANCZOS)
    im.save(f'{OUT}/{c}.jpg',quality=78,optimize=True)
    pl=[page_file(i['ref'],j,pgs) for j in shown]
    # yellow marks on the page where the quoted words are (fractions of that page picture)
    m=hl_mask(i).astype(np.uint8); n,lab,st,_=cv2.connectedComponentsWithStats(m)
    mi=shown.index(k); p0=pl[mi]; ph=p0['bottom']-p0['top']; marks=[]
    for j in range(1,n):
        x,y,w,h,a=st[j]
        if a<400: continue
        Y=i['y']+y-p0['top']
        if 0<=Y<ph: marks.append([mi,round(x/2048,4),round(Y/ph,4),round(w/2048,4),round(h/ph,4)])
    res[c]={'file':f'crops/artscroll/{c}.jpg','w':im.width,'h':im.height,
            'pages':[{k2:v for k2,v in p.items() if k2 in('file','w','h')} for p in pl],'marks':marks}
    if note: seams.append((c,r['ref'],note))
json.dump(res,open('/home/claude/guemara-words/public/data/crops/artscroll.json','w'),ensure_ascii=False,indent=0)
json.dump({'flags':flags,'seams':seams},open('art_report.json','w'),ensure_ascii=False,indent=1)
print(len(res),'cards;',len(pages_done),'pages;',len(seams),'joined across screens;',len(flags),'flagged')
for f in flags: print('FLAG',f)
