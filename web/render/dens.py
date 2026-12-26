import re,json,math
src=open('scene.py').read(); TOP=.76;WY=.62
g=dict(TOP=TOP,WY=WY,SGP=(-.12,WY,1.66),LPP=(-.45,.19,TOP+.13))
PTS={'sign':[(x,.58,z) for x in(-.36,.12) for z in(1.42,1.92)],'phone':[(x,-.13,z) for x in(.02,.1) for z in(.78,.92)],'lap':[(x,y,z) for x,y,z in((-.6,.15,.78),(-.26,.24,.78),(-.6,.2,1.0),(-.26,.28,1.0),(-.55,-.07,.77),(-.2,.02,.77))],'balls':[(.23,.2,.85)],'wall':[(x,.6,z) for x in(-1.5,-.8,.4,1.2) for z in(1.13,.8,1.6)]}
def load(name):
    K=eval(re.search(name+r' = (\[.*?\)\])',src,re.S)[1],g)
    def pose(t):
        i=0
        while i<len(K)-2 and t>K[i+1][0]: i+=1
        a,b=K[i],K[i+1]; x=min(1,max(0,(t-a[0])/(b[0]-a[0]))); x=x**3*(x*(x*6-15)+10)
        L=lambda p,q:[u+(v-u)*x for u,v in zip(p,q)]
        return L(a[1],b[1]),L(a[2],b[2]),*[a[j]+(b[j]-a[j])*x for j in(3,4,5)]
    return pose
def proj(p,c,k,lens,sx,sy,asp):
    f=[k[i]-c[i] for i in range(3)];n=math.hypot(*f);f=[v/n for v in f]
    r=[f[1],-f[0],0];n=math.hypot(*r);r=[v/n for v in r];u=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]]
    d=[p[i]-c[i] for i in range(3)];z=sum(a*b for a,b in zip(d,f))
    if z<.05:return None
    m=max(1,asp); s=lens/24/z
    return (sum(a*b for a,b in zip(d,r))*s-sx*m,sum(a*b for a,b in zip(d,u))*s-sy*m) # وحدة: ارتفاع الصورة
def disp(pose,a,b,asp):
    A,B=pose(a),pose(b);m=0
    for g_ in PTS.values():
        for p in g_:
            u,v=proj(p,*A,asp),proj(p,*B,asp)
            if u and v and all(abs(q[0])<asp/2+.05 and abs(q[1])<.55 for q in(u,v)): m=max(m,math.dist(u,v))
    return m/max(1,asp)
if __name__=='__main__':
    for name,asp in(('WIDE',1.6),('TALL',720/1290)):
        T=json.load(open(name.lower()+'.json'));P=load(name);d=[disp(P,a,b,asp) for a,b in zip(T,T[1:])]
        print(name,[round(x*100,1) for x in d]); 
        for r in(.02,.03,.04): print(r,'extra real',sum(math.ceil(x/r)-1 for x in d if x))
        print('total interp@.008',sum(max(1,math.ceil(x/.008)) for x in d))
