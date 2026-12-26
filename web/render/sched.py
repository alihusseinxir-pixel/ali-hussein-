import re,json,math
src=open('scene.py').read(); TOP=.76;WY=.62
g=dict(TOP=TOP,WY=WY,SGP=(-.12,WY,1.66),LPP=(-.45,.19,TOP+.13))
for name,N in (('WIDE',88),('TALL',60)):
    K=eval(re.search(name+r' = (\[.*?\)\])',src,re.S)[1],g)
    def pose(t):
        i=0
        while i<len(K)-2 and t>K[i+1][0]: i+=1
        a,b=K[i],K[i+1]; x=min(1,max(0,(t-a[0])/(b[0]-a[0]))); x=x**3*(x*(x*6-15)+10)
        L=lambda p,q:[u+(v-u)*x for u,v in zip(p,q)]
        c,k=L(a[1],b[1]),L(a[2],b[2]); d=math.dist(c,k); return c,[(k[j]-c[j])/d for j in range(3)],d
    M=2500; cost=[0]; p=pose(0)
    for m in range(1,M+1):
        t=5*m/M; q=pose(t); w=1.0*math.dist(p[0],q[0])/q[2]+2.2*math.dist(p[1],q[1])
        base=.35 if 1.1<t<4.05 or t>4.6 else .3
        for a,b in((1.22,1.4),(2.02,2.16),(2.36,2.56),(2.62,2.78),(2.82,2.98),(3.3,3.5),(3.56,3.78)):
            if a<t<b: base=1.6
        cost.append(cost[-1]+w+base*5/M); p=q
    out=[];j=0
    for i in range(N):
        while cost[j]<cost[-1]*i/(N-1)-1e-9:j+=1
        out.append(round(5*j/M,3))
    print(name,out); json.dump(out,open(name.lower()+'.json','w'))
