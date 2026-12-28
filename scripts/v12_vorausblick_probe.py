"""Nutzt ein Einstieg Kurse aus der Zukunft? Daten nach dem Einstieg werden abgeschnitten, das Signal muss gleich bleiben.

Braucht /tmp/alt (scripts/v12_unberuehrt.py) und /home/claude/daten. Aufruf: PYTHONPATH=src python3 scripts/v12_vorausblick_probe.py
"""
# ruff: noqa
import sys,numpy as np
from pathlib import Path
sys.path[:0]=['src','scripts']
import v11_signalfilter as v, v12_unberuehrt as z
from sofort_signal import ms
from trading_agent.kurzfrist.engine import H,Reihe
from trading_agent.kurzfrist.sofort import signale,verwalte
def probe(name,r15,r4,rd,w,n=150):
  voll=signale(r15,r4,rd,H); tr=verwalte('X',voll,r15,r4,v.FUT,*w); rng=np.random.default_rng(1); f=[]; stopdiff=0; art={}
  for i in rng.choice(len(tr),min(n,len(tr)),replace=False):
    t=tr[i]; T=t.einstieg_t; j=int(np.searchsorted(r15.t,T))
    s=lambda r,d:Reihe(*(getattr(r,k)[r.t+d<=T] for k in 'tohlcv'))
    a=s(r15,900000); o=float(r15.o[j])
    # nur die Eroeffnung der Einstiegskerze ist bekannt, der Rest wird mit Unsinn gefuellt
    a2=Reihe(*(np.append(getattr(a,k),x) for k,x in zip('tohlcv',(T,o,o*1.5,o*0.5,o,1e12))))
    got=[x for x in signale(a2,s(r4,4*H),s(rd,24*H),H,laufend=True) if x[0]==j]
    if not got: f.append((T,t.seite,(T//H)%4))
    elif got[0][1]!=t.seite or abs(got[0][2]-t.stop)>1e-9: stopdiff+=1
  print(name,'geprueft',min(n,len(tr)),'fehlend',len(f),'anderer Stop/Seite',stopdiff,f[:5])
C=Path('/tmp/alt'); D=Path('/home/claude/daten')
for c in('BTC','ETH'): probe(c+' alt',*[z.reihe(C,c,t) for t in('15m','4h','1d')],(ms(2018,1),ms(2020,9)))
for c in v.KERN: probe(c+' neu',*v.lade(D,c),(ms(2021,1),ms(2026,12)))
