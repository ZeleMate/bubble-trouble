import numpy as np, sys
from PIL import Image
P=sys.argv[1]; rng=np.random.default_rng(7)
N=512
def pn(n,f,seed):  # periodic value noise
    r=np.random.default_rng(seed).random((f,f)); u=np.arange(n)/n*f; i=u.astype(int); t=u-i; t=t*t*(3-2*t)
    a=r[np.ix_(i%f,i%f)];b=r[np.ix_(i%f,(i+1)%f)];c=r[np.ix_((i+1)%f,i%f)];d=r[np.ix_((i+1)%f,(i+1)%f)]
    tx=t[None];ty=t[:,None]; return (a*(1-tx)+b*tx)*(1-ty)+(c*(1-tx)+d*tx)*ty
def fbm(n,f,seed,o=5): return sum(pn(n,f*2**k,seed+k)*.5**k for k in range(o))/sum(.5**k for k in range(o))
Y,X=np.mgrid[0:N,0:N]
def polar(cx,cy):
    dx=(X-cx+N/2)%N-N/2; dy=(Y-cy+N/2)%N-N/2; return np.hypot(dx,dy),np.arctan2(dy,dx)
H=fbm(N,5,1)*22; C=np.zeros((N,N,3)); g=fbm(N,16,40)
C[:]=np.array([.07,.17,.19]); C*=(.6+.8*g)[...,None]
def put(h,m,col):
    global H,C
    on=(m>0)&(h>H); H=np.where(on,h,H); C=np.where(on[...,None],col,C)
for k in range(78):  # leafy reef rosettes
    cx,cy=rng.random(2)*N; R=rng.uniform(26,54); n=rng.integers(6,10); a0=rng.random()*6.28
    r,t=polar(cx,cy); pet=np.abs(np.cos((t-a0)*n/2)); rim=R*(.38+.62*pet**.6); q=r/rim
    h=8+rng.uniform(4,20)+15*np.sqrt(np.clip(1-q*q,0,1))*(.55+.45*pet)-9*np.exp(-(r/(R*.16))**2)+2*np.cos(r*.5)*(q<1)
    base=np.array([[.20,.36,.40],[.15,.29,.33],[.26,.42,.44],[.13,.30,.27]][rng.integers(4)])*rng.uniform(.75,1.2)
    put(h,q<1,base*(.55+.6*pet)[...,None]*(.8+.5*g)[...,None])
for cx,cy in [(95,120),(350,70),(230,330),(440,400)]:  # olive sponges
    r,t=polar(cx,cy); rim=30+6*np.sin(3*t+cx); q=r/rim; pit=np.sin(X*.42)*np.sin(Y*.42)
    put(34+24*np.sqrt(np.clip(1-q*q,0,1))-7*(pit>.55),q<1,np.array([.62,.55,.22])*(1-.45*(pit>.55))[...,None])
for cx,cy,R,a in [(190,200,74,.3),(455,235,62,1.0),(70,400,66,2.0),(330,470,54,.7)]:  # starfish
    r,t=polar(cx,cy); tt=t-a+.22*np.sin(r*.05); arm=np.abs(((tt*5/(2*np.pi))+.5)%1-.5)*2
    w=np.clip(1-r/R,0,1); wid=.16+.60*np.exp(-(r/(R*.2))**2)+.10*w; q=arm*np.maximum(r,1)/(R*.42*(wid)+1e-6)
    m=(q<1)&(r<R); h=44+20*np.sqrt(np.clip(1-q*q,0,1))*(.35+.65*w)+2.5*(np.sin(r*.7)>.2)
    put(h,m,np.array([.72,.17,.09])*(.70+.35*w)[...,None])
gx=(np.roll(H,-1,1)-np.roll(H,1,1))*.34; gy=(np.roll(H,-1,0)-np.roll(H,1,0))*.34
n=np.dstack([-gx,-gy,np.ones_like(H)]); n/=np.linalg.norm(n,axis=2,keepdims=True)
L=np.array([-.5,-.62,.6]);L/=np.linalg.norm(L); hv=L+np.array([0,0,1]);hv/=np.linalg.norm(hv)
F=np.fft.fft2(H); fy=np.fft.fftfreq(N)[:,None];fx=np.fft.fftfreq(N)[None]
bl=lambda s,Z=F:np.real(np.fft.ifft2(Z*np.exp(-2*(np.pi*s)**2*(fx**2+fy**2))))
ao=np.clip(1-(bl(14)-H)*.045,.12,1.15)
S=C*(.22+1.15*np.clip(n@L,0,1))[...,None]*ao[...,None]+.16*(np.clip(n@hv,0,1)**24)[...,None]*ao[...,None]
S=np.dstack([bl(1.5,np.fft.fft2(S[...,i])) for i in range(3)])  # soft focus, so sprites stay the sharpest thing on screen
S=S.reshape(256,2,256,2,3).mean((1,3)); y=S@[.2126,.7152,.0722]
# match the measured 1996 floor: L10~.03 L50~.12 L90(floor only)~.30, saturation ~.65
tgt=np.interp(y,np.quantile(y,[0,.1,.5,.9,1]),[.005,.03,.115,.27,.50]); S*=(tgt/np.maximum(y,1e-4))[...,None]
m=S.mean(2,keepdims=True); S=np.clip(m+(S-m)*1.22,0,1)
B=np.array([[0,8,2,10],[12,4,14,6],[3,11,1,9],[15,7,13,5]])/16-.5
dz=lambda a,l=28:np.clip(np.round((a+np.tile(B,(a.shape[0]//4,a.shape[1]//4))[...,None]*.035)*l)/l,0,1)
floor=Image.fromarray((dz(S)*255).astype('uint8')); floor.save(P+'/seabed.png')
# pearlescent bubble
def ball(hi,mid,lo,rimc,marb,seed,n=40,k=8):
    M=n*k; yy,xx=(np.mgrid[0:M,0:M]+.5)/M*2-1; s=.985; xx/=s;yy/=s; r=np.hypot(xx,yy); z=np.sqrt(np.clip(1-r*r,0,1))
    f=fbm(M,4,seed,4); wx=fbm(M,3,seed+9,3); sw=np.sin((xx*2.2+yy*1.4+wx*5+f*3)*2.2)
    hx=np.gradient(sw,axis=1)*6*marb; hy=np.gradient(sw,axis=0)*6*marb
    nn=np.dstack([xx-hx,yy-hy,z+.12]);nn/=np.linalg.norm(nn,axis=2,keepdims=True)
    d=np.clip(nn@L,0,1); wrap=np.clip((nn@L)*.6+.5,0,1); hi,mid,lo,rimc=map(np.array,(hi,mid,lo,rimc))
    c=lo+(mid-lo)*np.clip(wrap*1.6,0,1)[...,None]+(hi-mid)*np.clip(d*1.35-.25,0,1)[...,None]; c=c*(1+.07*marb*sw)[...,None]
    c+=(np.clip(nn@hv,0,1)**60)[...,None]*.6
    c=np.where((r>.945)[...,None],rimc,c); a=(r<1)*1.
    c=(c.clip(0,1)*a[...,None]).reshape(n,k,n,k,3).mean((1,3)); a=a.reshape(n,k,n,k).mean((1,3)); c/=np.maximum(a,1e-3)[...,None]
    return Image.fromarray((np.dstack([dz(c),a>=.45])*255).astype('uint8'),'RGBA')
bub=ball([.97,.97,1],[.83,.83,.98],[.52,.50,.88],[.20,.16,.52],1,3)
bub.save(P+'/bubble.png'); ball([.35,.5,1],[.06,.14,.95],[.0,.02,.45],[0,0,.25],.3,5).save(P+'/b1.png'); ball([1,.6,1],[.92,.2,.85],[.45,.02,.45],[.25,0,.3],.3,6).save(P+'/b2.png')
grid="..c...c..c...c..|.cccc.ccc.ccc.c.|................|cc.ccc.cc.ccc.cc|....c......c....|.ccc.cccccc.ccc.|......c..c......|cc.cc.c.cc.cc.cc|................|c.ccc.c...cc.cc.|.c..c.....c..c..".split('|')
spr={}
def S40(n):
    if n not in spr: spr[n]=Image.open(f'{P}/s40/{n}.png')
    return spr[n]
hud=Image.open(sys.argv[2]).convert('RGB').crop((314,610,954,651)) ; hud=hud.resize((640,41))
bg=Image.new('RGB',(640,480)); [bg.paste(floor,(x,y)) for x in range(0,640,256) for y in range(0,480,256)]
bg.paste(hud,(0,439))
cells={(x,y) for y,r in enumerate(grid) for x,c in enumerate(r) if c=='c'}
from math import sin,cos,pi
def star(sz,col,rot):
    k=8;M=sz*k;yy,xx=(np.mgrid[0:M,0:M]+.5)/M*2-1;r=np.hypot(xx,yy);t=np.arctan2(yy,xx)+rot
    e=np.abs(((t*5/(2*pi))%1)-.5)*2; lim=.42+.55*e; a=r<lim; rim=r>lim-.16; sh=.75+.45*np.clip(-(xx+yy)*.7+e*.4,-.5,1)
    c=np.array(col)*sh[...,None]; c=np.where(rim[...,None],np.array(col)*.22,c).clip(0,1)*a[...,None]
    c=c.reshape(sz,k,sz,k,3).mean((1,3));q=a.reshape(sz,k,sz,k).mean((1,3));c/=np.maximum(q,1e-3)[...,None]
    return Image.fromarray((np.dstack([c.clip(0,1),q>.45])*255).astype('uint8'),'RGBA')
def burst(sz,f):
    k=6;M=sz*k;yy,xx=(np.mgrid[0:M,0:M]+.5)/M*2-1;r=np.hypot(xx,yy);t=np.arctan2(yy,xx)+f*.3
    lim=.66+.30*np.abs(((t*12/(2*pi))%1)-.5)*2; a=r<lim; c=np.where((r<lim*.72)[...,None],[1,.55,.08],[1,.93,.35]); c=c*a[...,None]
    c=c.reshape(sz,k,sz,k,3).mean((1,3));q=a.reshape(sz,k,sz,k).mean((1,3));c/=np.maximum(q,1e-3)[...,None]
    return Image.fromarray((np.dstack([c.clip(0,1),q>.45])*255).astype('uint8'),'RGBA')
frames=[];px,py,d=7.,10.,6; seq=[]
idle=lambda n,d:[('idle',d,f%10) for f in range(n)]
# facing ids: 0 right 2 up 4 left 6 down
plan=[(('i',6),30),(('t',[7,0,1]),3),(('m',2,0,-1),28),(('t',[3]),2),(('i',4),8),(('p',4),8),(('i',4),16),(('t',[5]),2),(('i',6),30)]
fr=0; bx=None; hit=None; U=[[7.,4.,4],[0.,4.,6],[14.,2.,0]]
for (act,n) in plan:
    for f in range(n):
        if act[0]=='i': s=f'pip_idle_{act[1]}_{(f//3)%10}'
        elif act[0]=='t': s=f'pip_swim_{act[1][f*len(act[1])//n]}_{fr%8}'
        elif act[0]=='m': s=f'pip_swim_{act[1]}_{fr%8}'; px+=act[2]*4/n; py+=act[3]*4/n
        else:
            s=f'pip_push_{act[1]}_{min(3,f//2)}'
            if f==4: cells.discard((6,6)); bx=6.
        if bx is not None and bx>0: bx=max(0,bx-.42)
        im=bg.copy()
        ux=U[0]; ux[0]=7.5+2.3*sin(fr*.05); ux[2]=0 if cos(fr*.05)>0 else 4
        u=U[1]
        if hit is None:
            t=fr*.055; u[1]=min(6,4+t) if t<2 else 6; u[0]=max(0,t-2)*.75 if t>2 else 0; u[2]=6 if t<2 else 0
            if bx is not None and bx<u[0]+.7: hit=(fr,bx-.2,u[0])
        u=U[2]; u[0]=13.2+1.1*sin(fr*.045); u[2]=0 if cos(fr*.045)>0 else 4
        for x,y in cells: im.paste(bub,(x*40,y*40),bub)
        for i,(x,y,dd) in enumerate(U):
            if i==1 and hit: continue
            a=S40(f'urchin_{dd}_{(fr//2)%8}'); im.paste(a,(round(x*40),round(y*40)),a)
        if bx is not None: im.paste(bub,(round(bx*40),240),bub)
        a=S40(s); im.paste(a,(round(px*40),round(py*40)),a)
        if hit:
            e=fr-hit[0]; cx,cy=round(hit[1]*40)+20,260
            if e<9: b=burst([30,44,52,52,48,44,36,28,18][e],e); im.paste(b,(cx-b.width//2,cy-b.height//2),b)
            if e<26:
                for k in range(7):
                    an=k*.9+.3; q=star(15,[.20,.85,.22],e*.35+k); im.paste(q,(round(cx+cos(an)*e*4.2-8),round(cy+sin(an)*e*3.6+e*e*.12-8)),q)
        for k in range(5):  # wobbling air bubbles
            t=(fr*1.7+k*97)%460; R=5+k%3*3; wob=1+.18*sin(fr*.4+k); x0=70+k*131+9*sin(fr*.12+k); y0=435-t
            from PIL import ImageDraw; D=ImageDraw.Draw(im); D.ellipse([x0-R*wob,y0-R/wob,x0+R*wob,y0+R/wob],outline=(235,245,255)); D.point([(x0-R*.4,y0-R*.4),(x0-R*.4+1,y0-R*.4)],fill=(255,255,255))
        frames.append(im); fr+=1
frames[5].save(P+'/still.png'); frames[72 if len(frames)>72 else -1].save(P+'/still2.png')
h=hit[0] if hit else 90; frames[h+4].save(P+'/still3.png')
pal=[f.quantize(256,method=Image.Quantize.MEDIANCUT,dither=Image.Dither.NONE) for f in [frames[h+4]]][0]
q=[f.quantize(palette=pal,dither=Image.Dither.NONE) for f in frames]
q[0].save(P+'/living-pip.gif',save_all=True,append_images=q[1:],duration=50,loop=0,optimize=True)
print(len(frames),'hit',hit)

[f.save(f'{P}/fr_{i:03d}.png') for i,f in enumerate(frames) if i in (12,20,62,74,h+2,h+9)]
