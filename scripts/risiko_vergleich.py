"""Was bringt mehr Risiko je Trade? V8 S1, 2024 bis 11/2026, Kraken-Kosten, 1.000 EUR, 1 Jahr.

2-Wochen-Abschnitte werden zufaellig gezogen (20.000 Wege). Aufruf: PYTHONPATH=src python3 scripts/risiko_vergleich.py
"""
# ruff: noqa
import sys,numpy as np
from pathlib import Path
sys.path[:0]=['src','scripts']
from sofort_signal import FUT,ms
from trading_agent.kurzfrist.engine import H,H4,Reihe
from trading_agent.kurzfrist.sofort import signale,verwalte
d=Path('/home/claude/daten/npz'); T=[]
a,b=ms(2024,1),ms(2026,12)
for c in('BTC','ETH','SOL'):
    r15,r4,rd=(Reihe.aus_npz(d/f'{c}_{t}.npz') for t in('15m','4h','1d'))
    l=verwalte(c,signale(r15,r4,rd,H),r15,r4,FUT,a,b); 
    if c=='BTC': print([k for k in dir(l[0]) if not k.startswith('_')])
    T+=[(getattr(t,'ausstieg_t'),t.r) for t in l]
T.sort(); t=np.array([x[0] for x in T],float); r=np.array([x[1] for x in T]); W=14*864e5
print('n',len(r),'mittel',r.mean().round(3),'treffer',(r>0).mean().round(2))
k=((t-a)//W).astype(int); N=int((b-a)//W); wo=[r[k==i] for i in range(N)]; s=np.array([x.sum() for x in wo])
print('2-Wochen-Abschnitte',N,'plus',(s>0).mean().round(2),'minus',(s<0).mean().round(2),'ohne Trade',np.mean([len(x)==0 for x in wo]).round(2),'median R',np.median(s).round(2))
rng=np.random.default_rng(7); M=20000; J=26
for name,sh in(('wie Rueckblick',0),('halber Vorteil',r.mean()/2),('kein Vorteil',r.mean())):
  print(name)
  L=max(len(x) for x in wo); A=np.zeros((N,L)); mask=np.zeros((N,L))
  for i,x in enumerate(wo): A[i,:len(x)]=x-sh; mask[i,:len(x)]=1
  z=rng.integers(0,N,(M,J))
  for f in(.005,.01,.02,.03,.05,.1,.2):
    K=np.full(M,1000.);hoch=K.copy();dd=np.zeros(M);z50=np.zeros(M);kap=np.zeros(M,bool)
    for j in range(J):
      K0=K.copy()
      for q in range(L):
        K=np.maximum(0,K*(1+f*A[z[:,j],q])); hoch=np.maximum(hoch,K); dd=np.maximum(dd,1-K/hoch); kap|=K<500
      z50+=(K-K0>=50)
    print(f'{f:6.1%} median {np.median(K):8.0f}  schlechte10% {np.quantile(K,.1):7.0f}  minusjahr {np.mean(K<1000):.0%}  halbiert {kap.mean():.0%}  dd-median {np.median(dd):.0%}  2-Wochen>=50EUR {z50.mean()/J:.0%}')
