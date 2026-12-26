# يجمع الصور الكاملة والبينية بملف واحد لكل قياس: python pack.py <مجلد film> . يطبع أسماء الملفات
import json,sys,os,struct,hashlib,re,subprocess as sp
from concurrent.futures import ThreadPoolExecutor
D=sys.argv[1]; os.makedirs('webp',exist_ok=True)
for m,q in(('wide',(86,74)),('tall',(86,76))):
    T=json.load(open(m+'.json')); fr=[(T[i],f'out/{m}/{i:03d}.png',q[0],i) for i in range(len(T))]
    mids={}
    for f in os.listdir(f'out/{m}_between'):
        a=re.fullmatch(r'(\d+)_(\d+)\.png',f)
        if a: mids.setdefault(int(a[1]),[]).append(int(a[2]))
    for i,ks in mids.items():
        n=max(ks)+1; assert sorted(ks)==list(range(1,n)),(m,i)
        fr+=[(T[i]+(T[i+1]-T[i])*k/n,f'out/{m}_between/{i:03d}_{k:02d}.png',q[1],None) for k in ks]
    fr.sort()
    def enc(x):
        o='webp/'+m+'_'+x[1].replace('/','_')+f'.{x[2]}.webp'
        if not os.path.exists(o) or os.path.getmtime(o)<os.path.getmtime(x[1]): sp.run(['ffmpeg','-v','error','-y','-i',x[1],'-vf','unsharp=3:3:0.35','-c:v','libwebp','-quality',str(x[2]),'-compression_level','5',o],check=True)
        return open(o,'rb').read()
    data=list(ThreadPoolExecutor(4).map(enc,fr)); n=len(fr); order=[]; seen=set()
    real=[i for i,x in enumerate(fr) if x[3] is not None]
    for seq in(real[::6]+[n-1],real[::2],real,range(0,n,3),range(n)):
        for i in seq:
            if i not in seen: seen.add(i); order.append(i)
    head=json.dumps({'times':[round(x[0],4) for x in fr],'order':order,'sizes':[len(data[i]) for i in order]},separators=(',',':')).encode()
    blob=struct.pack('<I',len(head))+head+b''.join(data[i] for i in order)
    name=f'{m}-{hashlib.sha256(blob).hexdigest()[:8]}.bin'; open(f'{D}/{name}','wb').write(blob)
    print(m,name,n,round(len(blob)/1e6,1),'MB')
