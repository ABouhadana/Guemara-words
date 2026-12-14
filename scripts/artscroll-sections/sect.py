import numpy as np, cv2, pypdf, csv, os, json
from PIL import Image
PDF={'Beitzah':'{d}-Beitzah.pdf','Berakhot':'{d}-Berachos.pdf'}
_cache={}
def pages(ref):
    t,d=ref.split(':')[0].split(' ')
    f=PDF[t].format(d=d)
    if not os.path.exists(f): return None
    if f not in _cache: _cache[f]=[np.array(i.image.convert('RGB')) for p in pypdf.PdfReader(f).pages for i in p.images]
    return _cache[f]
def bars(pg):
    hsv=cv2.cvtColor(pg,cv2.COLOR_RGB2HSV)
    frac=((hsv[:,:,1]>60)&(hsv[:,:,2]>150))[:,150:1950].mean(1)
    rows=np.where(frac>0.7)[0]; g=[]; s=None
    for r in rows:
        if s is None or r>p+2:
            if s is not None and p-s>25: g.append((s,p))
            s=r
        p=r
    if s is not None and p-s>25: g.append((s,p))
    return g
def locate(crop, pgs):
    cg=cv2.cvtColor(crop,cv2.COLOR_RGB2GRAY); best=None
    for k,pg in enumerate(pgs):
        g=cv2.cvtColor(pg,cv2.COLOR_RGB2GRAY)
        if g.shape[1]!=cg.shape[1] or g.shape[0]<cg.shape[0]: continue
        _,mx,_,loc=cv2.minMaxLoc(cv2.matchTemplate(g,cg,cv2.TM_CCOEFF_NORMED))
        if not best or mx>best[0]: best=(mx,k,loc[1])
    return best
def card(row):
    pub=f"/home/claude/crop/orig/{row['card']}.jpg"
    im=Image.open(pub if os.path.exists(pub) else f"allcrops/{row['image']}").convert('RGB')
    if im.width!=2048: im=im.resize((2048,round(im.height*2048/im.width)),Image.LANCZOS)
    crop=np.array(im)
    pgs=pages(row['ref']); used=row['ref']
    if pgs is None: return None
    mx,k,y=locate(crop,pgs)
    if mx<0.9:   # the recording of a neighbouring amud may hold the passage
        t,d=row['ref'].split(':')[0].split(' '); num=int(d[:-1])
        for dn in (num-1,num,num+1):
            for sd in 'ab':
                a=f'{t} {dn}{sd}'
                if a==row['ref'].split(':')[0]: continue
                p2=pages(a+':1')
                if not p2: continue
                b=locate(crop,p2)
                if b and b[0]>mx: mx,k,y=b; pgs=p2; used=a+':1'
    pg=pgs[k]; H=crop.shape[0]
    diff=np.abs(crop.astype(int)-pg[y:y+H].astype(int)).sum(2)>60
    hr=np.where(diff.mean(1)>0.01)[0]
    yq=y+(int(hr.mean()) if len(hr) else H//2)
    b=bars(pg)
    above=[x for x in b if x[1]<yq]; below=[x for x in b if x[0]>yq]
    s0=above[-1][0] if above else 0
    s1=(below[0][0]-1) if below else pg.shape[0]
    return dict(card=row['card'],ref=used,pgs=pgs,match=round(mx,3),page=k,y=y,H=H,yq=yq,s0=s0,s1=s1,cut_top=not above,cut_bottom=not below,crop=crop,pg=pg)
def paint(info, y0, y1):
    big=info['pg'][y0:y1].copy(); y=info['y']; H=info['H']
    a,b=max(y,y0),min(y+H,y1)
    if b>a: big[a-y0:b-y0]=info['crop'][a-y:b-y]  # keep the yellow highlight
    return big
TOP, BOT = 270, 2550   # the app's own bars above and below the page
def trim(pg, y0, y1):
    y0=max(y0,TOP); y1=min(y1,BOT)
    g=cv2.cvtColor(pg[y0:y1],cv2.COLOR_RGB2GRAY)
    ink=np.where((g<200).mean(1)>0.002)[0]
    if len(ink): y0, y1 = y0+max(0,ink[0]-20), y0+min(len(g),ink[-1]+25)
    return y0, y1
def views(i):
    pg=i['pg']; y=i['y']; H=i['H']
    b0,b1=trim(pg,y-450,y+H+450); s0,s1=trim(pg,i['s0'],i['s1'])
    return paint(i,b0,b1), paint(i,s0,s1), (s0<=TOP+5 and i['cut_top']), (s1>=BOT-30 or i['cut_bottom'] and s1>=BOT-60)
def join(a, b, probe=140):
    """stack screen b under screen a, removing lines that appear on both"""
    ga=cv2.cvtColor(a,cv2.COLOR_RGB2GRAY); gb=cv2.cvtColor(b,cv2.COLOR_RGB2GRAY)
    tail=ga[-probe:]
    if gb.shape[0]>probe+10:
        _,mx,_,loc=cv2.minMaxLoc(cv2.matchTemplate(gb,tail,cv2.TM_CCOEFF_NORMED))
        if mx>0.93: return np.vstack([a, b[loc[1]+probe:]]), round(mx,3)
    return np.vstack([a, b]), None
def section_views(i, pgs):
    pg=i['pg']; k=i['page']; b=bars(pg)
    below=[x for x in b if x[0]>i['yq']]; above=[x for x in b if x[1]<i['yq']]
    s0,s1=trim(pg,i['s0'],i['s1'])
    sec=paint(i,s0,s1); pages_shown=[k]; note=''
    if not below and k+1<len(pgs):           # continues on the next screen
        nxt=pgs[k+1]; nb=bars(nxt); e=(nb[0][0]-1) if nb else BOT
        n0,n1=trim(nxt,TOP,e)
        part=paint(i,s0,BOT)
        sec,ov=join(part, nxt[n0:n1]); pages_shown.append(k+1); note=f'joined with next screen (overlap {ov})'
    whole=[pgs[j][TOP:BOT] for j in pages_shown]
    if len(whole)==2: whole_img,_=join(whole[0].copy(), whole[1])
    else: whole_img=whole[0].copy()
    # yellow highlight on the whole page too
    y=i['y']-TOP; H=i['H']
    if pages_shown[0]==k: whole_img[max(0,y):y+H]=i['crop'][max(0,-y):]
    return sec, whole_img, note
HL=np.array([252,231,168])/255.0
def hl_mask(i):
    """where the original crop has the yellow highlight (page coordinates of the crop)"""
    hsv=cv2.cvtColor(i['crop'],cv2.COLOR_RGB2HSV)
    m=((hsv[:,:,0]>=15)&(hsv[:,:,0]<=35)&(hsv[:,:,1]>35)&(hsv[:,:,2]>170)).astype(np.uint8)
    # the heading bars are yellow too: drop rows that are mostly coloured
    m[m.mean(1)>0.6]=0
    m=cv2.morphologyEx(m,cv2.MORPH_CLOSE,np.ones((9,25),np.uint8))
    return m.astype(bool)
def paint(info, y0, y1, pg=None):
    pg=info['pg'] if pg is None else pg
    big=pg[y0:y1].copy(); y=info['y']; H=info['H']; m=hl_mask(info)
    a,b=max(y,y0),min(y+H,y1)
    if b>a:
        reg=big[a-y0:b-y0].astype(float); mm=m[a-y:b-y]
        reg[mm]=reg[mm]*HL; big[a-y0:b-y0]=reg.astype(np.uint8)
    return big
def gap_rows(g):
    return np.where((g<200).mean(1)<0.001)[0]
def section_views(i, pgs):
    pg=i['pg']; k=i['page']; b=bars(pg)
    below=[x for x in b if x[0]>i['yq']]
    s0,s1=trim(pg,i['s0'],i['s1'])
    sec=paint(i,s0,s1); shown=[k]; note=''
    if not below and k+1<len(pgs):
        g=cv2.cvtColor(pg,cv2.COLOR_RGB2GRAY); gaps=gap_rows(g[:BOT]); cut=gaps[gaps>s0].max()+1   # end of the last whole line
        part=paint(i,s0,cut)
        nxt=pgs[k+1]; gn=cv2.cvtColor(nxt,cv2.COLOR_RGB2GRAY); nb=bars(nxt); e=(nb[0][0]-1) if nb else BOT
        ng=gap_rows(gn[TOP:e]); start=TOP+(ng[0] if len(ng) else 0)   # skip a partly visible first line
        # remove lines that appear on both screens
        last=part[-60:]
        rest=nxt[start:e]; ov=None
        _,mx,_,loc=cv2.minMaxLoc(cv2.matchTemplate(cv2.cvtColor(rest,cv2.COLOR_RGB2GRAY),cv2.cvtColor(last,cv2.COLOR_RGB2GRAY),cv2.TM_CCOEFF_NORMED))
        if mx>0.93: rest=rest[loc[1]+60:]; ov=round(mx,3)
        r0,r1=trim(np.vstack([np.full((TOP,2048,3),255,np.uint8),rest,np.full((2732-TOP-len(rest),2048,3),255,np.uint8)]) if len(rest)<2732-TOP else rest, TOP, TOP+len(rest))
        rest=rest[:r1-TOP]
        sec=np.vstack([part,np.full((14,2048,3),255,np.uint8),rest]); shown.append(k+1); note=f'joined with next screen (repeated lines: {ov})'
    whole=[paint(i,TOP,BOT) if j==k else pgs[j][TOP:BOT] for j in shown]
    sep=np.full((24,2048,3),(200,200,200),np.uint8)
    return sec, (np.vstack([whole[0],sep,whole[1]]) if len(whole)==2 else whole[0]), note
def page_bottom(pg):
    """row where the app's bottom bar starts (thin separator line under the text)"""
    g=cv2.cvtColor(pg,cv2.COLOR_RGB2GRAY); ink=(g<200).mean(1)>0.002
    for y in range(2530,2620):
        if not ink[y:y+6].any():                       # a blank gap…
            z=y+6
            while z<2700 and not ink[z]: z+=1
            t=z
            while t<2700 and ink[t]: t+=1
            if t-z<=8 and not ink[t:t+10].any():        # …then a thin line, then blank again
                return y
    return 2550
_trim_old=trim
def trim(pg, y0, y1):
    global BOT
    BOT=page_bottom(pg); return _trim_old(pg,y0,y1)
def section_views(i, pgs):
    pg=i['pg']; k=i['page']; b=bars(pg); bot=page_bottom(pg)
    below=[x for x in b if x[0]>i['yq']]
    s0,s1=trim(pg,i['s0'],min(i['s1'],bot))
    sec=paint(i,s0,s1); shown=[k]; note=''
    if not below and k+1<len(pgs):
        g=cv2.cvtColor(pg,cv2.COLOR_RGB2GRAY); gaps=gap_rows(g[:bot+1]); cut=gaps[gaps>s0].max()+1
        part=paint(i,s0,cut)
        nxt=pgs[k+1]; gn=cv2.cvtColor(nxt,cv2.COLOR_RGB2GRAY); nb=bars(nxt); nbot=page_bottom(nxt); e=(nb[0][0]-1) if nb else nbot
        ng=gap_rows(gn[TOP:e]); start=TOP+(ng[0] if len(ng) else 0)
        rest=nxt[start:e]; ov=None; last=part[-60:]
        _,mx,_,loc=cv2.minMaxLoc(cv2.matchTemplate(cv2.cvtColor(rest,cv2.COLOR_RGB2GRAY),cv2.cvtColor(last,cv2.COLOR_RGB2GRAY),cv2.TM_CCOEFF_NORMED))
        if mx>0.93: rest=rest[loc[1]+60:]; ov=round(mx,3)
        gr=cv2.cvtColor(rest,cv2.COLOR_RGB2GRAY); inkr=np.where((gr<200).mean(1)>0.002)[0]
        if len(inkr): rest=rest[max(0,inkr[0]-8):inkr[-1]+25]
        sec=np.vstack([part,rest]); shown.append(k+1); note=f'joined with next screen (repeated lines: {ov})'
    whole=[]
    for j in shown:
        p=pgs[j]; bb=page_bottom(p)
        whole.append(paint(i,TOP,bb) if j==k else p[TOP:bb])
    sep=np.full((24,2048,3),(200,200,200),np.uint8)
    return sec, (np.vstack([whole[0],sep,whole[1]]) if len(whole)==2 else whole[0]), note
def bands(g, y0, y1):
    ink=(g[y0:y1]<200).mean(1)>0.002; out=[]; s=None
    for k,v in enumerate(ink):
        if v and s is None: s=k
        if not v and s is not None: out.append((y0+s,y0+k)); s=None
    if s is not None: out.append((y0+s,y1))
    return [b for b in out if b[1]-b[0]>=6]
def sim(a,b):
    h=min(a.shape[0],b.shape[0],40)
    A=cv2.resize(a,(1024,h)).astype(float); B=cv2.resize(b,(1024,h)).astype(float)
    A-=A.mean(); B-=B.mean(); d=np.sqrt((A*A).sum()*(B*B).sum())
    return (A*B).sum()/d if d else 0
def section_views(i, pgs):
    pg=i['pg']; k=i['page']; b=bars(pg); bot=page_bottom(pg)
    below=[x for x in b if x[0]>i['yq']]
    s0,s1=trim(pg,i['s0'],min(i['s1'],bot))
    sec=paint(i,s0,s1); shown=[k]; note=''
    g=cv2.cvtColor(pg,cv2.COLOR_RGB2GRAY)
    bd=bands(g,s0,bot)
    reaches=bool(bd) and bd[-1][1]>=bot-45          # the text runs to the bottom of the screen
    if not below and reaches and k+1<len(pgs):
        mh=np.median([x[1]-x[0] for x in bd]) if bd else 0
        full=bd if (bd[-1][1]-bd[-1][0])>=0.8*mh else (bd[:-1] or bd)   # drop the last line only if the bottom bar cuts it
        cut=full[-1][1]+6
        part=paint(i,s0,cut); last=g[full[-1][0]:full[-1][1]]
        nxt=pgs[k+1]; gn=cv2.cvtColor(nxt,cv2.COLOR_RGB2GRAY); nb=bars(nxt); nbot=page_bottom(nxt); e=(nb[0][0]-1) if nb else nbot
        nl=bands(gn,TOP,e)
        if nl and nl[0][0]<=TOP+3: nl=nl[1:]                      # cut by the top of the screen
        med=np.median([x[1]-x[0] for x in nl]) if nl else 0
        sharp=lambda bb: cv2.Laplacian(gn[bb[0]:bb[1]],cv2.CV_64F).var()
        ms=np.median([sharp(x) for x in nl[1:6]]) if len(nl)>2 else 0
        while nl and (nl[0][1]-nl[0][0]<0.7*med or sim(gn[nl[0][0]:nl[0][1]],last)>0.85 or (ms and sharp(nl[0])<0.5*ms)): nl=nl[1:]   # partial, repeated or blurred line
        if nl:
            rest=nxt[nl[0][0]-6:nl[-1][1]+25]
            sec=np.vstack([part,rest]); shown.append(k+1); note='joined with next screen'
    whole=[]
    for j in shown:
        p=pgs[j]; bb=page_bottom(p)
        whole.append(paint(i,TOP,bb) if j==k else p[TOP:bb])
    sep=np.full((24,2048,3),(200,200,200),np.uint8)
    return sec, (np.vstack([whole[0],sep,whole[1]]) if len(whole)==2 else whole[0]), note
_sv_forward=section_views
def first_lines(gn, y0, e, last):
    nl=bands(gn,y0,e)
    if nl and nl[0][0]<=y0+3 and len(nl)>1: nl=nl[1:]
    med=np.median([x[1]-x[0] for x in nl]) if nl else 0
    sharp=lambda bb: cv2.Laplacian(gn[bb[0]:bb[1]],cv2.CV_64F).var()
    ms=np.median([sharp(x) for x in nl[1:6]]) if len(nl)>2 else 0
    while nl and (nl[0][1]-nl[0][0]<0.7*med or (last is not None and sim(gn[nl[0][0]:nl[0][1]],last)>0.85) or (ms and sharp(nl[0])<0.5*ms)): nl=nl[1:]
    return nl
def section_views(i, pgs):
    sec, whole, note = _sv_forward(i, pgs)
    pg=i['pg']; k=i['page']; b=bars(pg)
    above=[x for x in b if x[1]<i['yq']]
    if above or k==0: return sec, whole, note
    prev=pgs[k-1]; gp=cv2.cvtColor(prev,cv2.COLOR_RGB2GRAY); pbot=page_bottom(prev)
    pb=[x for x in bars(prev) if x[0]<pbot]
    if not pb: return sec, whole, note            # no heading on the previous screen either: keep what we have
    start=pb[-1][0]
    bd=bands(gp,pb[-1][1]+2,pbot)
    if not bd:
        if pb[-1][1]<pbot-45: return sec, whole, note
        head=prev[start:pb[-1][1]+6]; last=None             # only the heading bar sits at the bottom of the previous screen
    else:
        if bd[-1][1]<pbot-45: return sec, whole, note   # the previous screen's section ended before its bottom
        mh=np.median([x[1]-x[0] for x in bands(gp,TOP,pbot)]); full=bd if (bd[-1][1]-bd[-1][0])>=0.8*mh else (bd[:-1] or bd)
        head=prev[start:full[-1][1]+6]; last=gp[full[-1][0]:full[-1][1]]
    # this screen: drop the cut / repeated / blurred top lines of what we already have
    g=cv2.cvtColor(pg,cv2.COLOR_RGB2GRAY)
    s0,s1=trim(pg,i['s0'],min(i['s1'],page_bottom(pg)))
    nl=first_lines(g,TOP,s1,last)
    if not nl: return sec, whole, note
    cut0=nl[0][0]-6
    # keep the forward part (already in sec) but start it at cut0 instead of s0
    sec=np.vstack([head, sec[max(0,cut0-s0):]]); note=(note+'; ' if note else '')+'joined with previous screen'
    pgsh=[prev[TOP:pbot], whole]
    sep=np.full((24,2048,3),(200,200,200),np.uint8)
    return sec, np.vstack([pgsh[0],sep,pgsh[1]]), note
