/* ---------- page ---------- */
let P=null,cfg={w:2,rob:16,iq:3,lsq:3,prf:32,fprf:32,ooo:1,eb:0,btb:8,ras:8,bp:'2bit',miss:12,spec:0},S=null,total=0,sel=null,hov=null,hovPc=null,escHold=undefined,timer=null,exIdx=0,capped=false,anim=false,vert=false;
const CFG=['w','rob','iq','lsq','prf','fprf','ooo','eb','btb','ras','miss','spec'];
const DEF={w:'2',rob:'16',iq:'3',lsq:'3',prf:'32',fprf:'32',ooo:'1',eb:'0',btb:'8',ras:'8',bp:'2bit',miss:'12',spec:'0'};

function readCfg(){for(const k of CFG)cfg[k]=+$(k).value;cfg.bp=$('bp').value}
function goto(k){S=init(P,cfg);while(S.cycle<k&&!S.done)step(S);render()}
function rebuild(keep){
  const p=parse($('src').value);
  $('err').innerHTML=p.errs.map(e=>`<li>${esc(e)}</li>`).join('');
  if(p.errs.length){stop();return}
  P=p;readCfg();$('lmp').textContent=cfg.miss;$('lmiss').textContent=1+cfg.miss;
  const fin=runAll(P,cfg);total=fin.cycle;capped=!fin.done;
  const alt=[['This core',cfg,1],[cfg.eb?'Same, but beq / bne checked in execute':'Same, but beq / bne checked in decode',{...cfg,eb:cfg.eb?0:1}],['Same, but in-order issue',{...cfg,ooo:0}],['1-wide, in-order',{...cfg,ooo:0,w:1}]];
  const res=alt.map(([n,c,me])=>{const r=me?fin:runAll(P,c);return{n,me,cy:r.cycle,ipc:r.cycle?r.st.commit/r.cycle:0,done:r.done}});
  const mx=Math.max(...res.map(r=>r.cy),1);
  $('bars').innerHTML=res.map(r=>`<div class="bar${r.me?' me':''}"><span>${r.n}</span><div><i style="width:${r.cy/mx*100}%"></i></div><em><b>${r.cy}${r.done?'':'+'}</b> cycles · IPC ${r.ipc.toFixed(2)}</em></div>`).join('');
  goto(Math.min(keep??0,total));
}

const hue=id=>(id*67)%360;
const tr=(s,n)=>s.length>n?s.slice(0,Math.max(1,n-1))+'…':s;
const T=(x,y,s,cls='',a)=>`<text x="${x}" y="${y}"${cls?` class="${cls}"`:''}${a?` text-anchor="${a}"`:''}>${esc(s)}</text>`;
function vtxt(d){const I=d.ins;if(I.t==='B')return d.taken?'taken':'not taken';if(I.t==='J')return 'jump';if(I.t==='RT')return d.next!=null?`back to ${hex(d.next*4)}`:'';if(I.t==='C')return d.val!=null?`x1 = ${hex(d.val)} (return address)`:'';if(I.t==='S')return `${fv(d.sval,I.op==='fsw')} → ${hex(d.addr)}`;if(d.elim&&d.st!=='C')return d.zero?`${RN(I.rd)} → p0, always 0 (a zero idiom)`:`${RN(I.rd)} → ${PN(d.pd)}, shared with ${RN(d.esrc)} (a copy)`;return hasDest(I)?VR(I.rd,d.val):''}
const ftag=d=>d.btbMiss?'not in BTB':d.ins.t==='B'?(d.predT?'guess T':'guess NT'):d.ins.t==='RT'?(d.rasSrc==='none'?'no guess':`${d.rasSrc==='ras'?'RAS':'BTB'} → ${hex(d.predNext*4)}`):d.ins.t==='C'?(S.cfg.ras?'push RAS':'BTB hit'):d.ins.t==='J'&&S.cfg.btb?'BTB hit':'';
const isWait=(d,c)=>d.st==='IQ'&&!d.src.every(s=>ready(s,c+1));
const NEW=/[FDRIWC!]/;
const MARK={WB:'✓',EX:'▸'};
const DEFS=`<defs>${['h','ha'].map(id=>`<marker id="${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0,1L10,5L0,9z" class="${id}"/></marker>`).join('')}</defs>`;
const W=(pts,on,end=true,cls='')=>`<polyline class="w${on?' on':''}${cls?' '+cls:''}" points="${pts}"${end?` marker-end="url(#${on?'ha':'h'})"`:''}/>`;
const ST=(x,y,n,name,cls='lb')=>`<text x="${x}" y="${y}" class="${cls}">${n?`<tspan class="num">${n}</tspan> `:''}${esc(name)}</text>`;
const rowCls=(d,extra='')=>`rw${sel===d.id?' on':NEW.test(d.ev[S.cycle]||'')?' nw':''}${extra}`;
function chip(d,x,y,w,h,txt,right='',k='p',extra=''){
  const n=Math.floor((w-12-(right?right.length*7.2+8:0))/7.2);
  return `<g class="${rowCls(d,extra)}" data-id="${d.id}" data-k="${k}" style="--h:${hue(d.id)}"><title>#${d.id} ${esc(d.ins.text)}</title><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3"/>${T(x+6,y+h/2+4.5,tr(txt,n))}${right?T(x+w-6,y+h/2+4.5,right,'r','end'):''}</g>`;
}
// a stacked buffer, like the boxes in a textbook figure: one row per entry
function stack(x,y,w,n,rh,items,fmt,k='p'){
  let o=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${n*rh}"/>`;
  for(let i=1;i<n;i++)o+=`<line class="sep" x1="${x}" y1="${y+i*rh}" x2="${x+w}" y2="${y+i*rh}"/>`;
  items.slice(0,n).forEach((d,i)=>{const [txt,right,dim]=fmt(d);o+=chip(d,x+1,y+i*rh+1,w-2,rh-2,txt,right,k,dim?' dm':'')});
  return o;
}

/* program listing: lines in the core take the colour of their instruction */
function codeBox(x,y,w,h){
  const c=S.cycle,L=[],rows=Math.max(3,Math.floor((h-6)/18)),live={},gone={};
  for(const I of P.prog){for(const l of I.labels)L.push({lab:l});L.push({I})}for(const l of P.endLabels)L.push({lab:l});
  for(const d of S.all){if(/^(F|D|IQ|EX|WB)$/.test(d.st))(live[d.ins.pc]??=[]).push(d);else if(d.st==='X'&&(d.ev[c]==='X'||d.ev[c-1]==='X'))(gone[d.ins.pc]??=[]).push(d)}
  const retAt=new Set(S.cfg.ras?S.ras:[]),fnL=new Set(P.prog.filter(I=>I&&I.t==='C').flatMap(I=>P.prog[I.target]?.labels||[]));
  const fi=L.findIndex(l=>l.I&&l.I.pc===S.pc),focus=fi<0?L.length-1:fi,old=S.rob[0]?L.findIndex(l=>l.I&&l.I.pc===S.rob[0].ins.pc):-1;
  let s0=Math.max(0,Math.min(L.length-rows,(old>=0&&old<focus?old:focus)-1));if(focus>=s0+rows)s0=focus-rows+1;s0=Math.max(0,s0);
  const hi=hovPc==null?-1:L.findIndex(l=>l.I&&l.I.pc===hovPc);if(hi>=0&&(hi<s0||hi>=s0+rows))s0=Math.max(0,Math.min(L.length-rows,hi-1));
  let o=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${h}"/>`;
  L.slice(s0,s0+rows).forEach((l,i)=>{const yy=y+3+i*18;
    if(l.lab){o+=T(x+24,yy+13,l.lab+':','dim');if(fnL.has(l.lab))o+=T(x+24+(l.lab.length+2)*7.8,yy+13,'(function)','sm');return}
    const I=l.I,lv=live[I.pc]||[],gn=gone[I.pc]||[];
    o+=`<g class="cl${lv.length?' in':''}" data-pc="${I.pc}"${lv.length?` style="--h:${hue(lv[0].id)}"`:''}><rect x="${x+2}" y="${yy}" width="${w-4}" height="17" rx="2"/>`;
    if(I.pc===S.pc&&!S.done)o+=T(x+7,yy+13,'▶','hot');else if(retAt.has(I.pc))o+=`<text x="${x+5}" y="${yy+13}" class="hot"><title>A ret will come back here (it is on the return address stack)</title>↩</text>`;
    const chips=[...lv.map(d=>[d,0]),...gn.map(d=>[d,1])].slice(0,3);
    let cx=x+w-5,cw0=chips.reduce((a,[d,g])=>a+(String(d.id).length+(g?2:1))*7.2+11,0);
    o+=T(x+20,yy+13,hex(I.pc*4),'rk')+T(x+64,yy+13,tr(I.text,Math.floor((w-70-cw0)/7.3)));
    for(const[d,g]of chips.reverse()){const t=(g?'✕':'')+'#'+d.id,cw=t.length*7.2+8;cx-=cw;
      o+=`<g class="rw${g?' xx':''}${sel===d.id?' on':''}" data-id="${d.id}" data-k="code" style="--h:${hue(d.id)}"><title>#${d.id} ${g?'thrown away':esc(d.st)}</title><rect x="${cx}" y="${yy+1}" width="${cw}" height="15" rx="3"/>${T(cx+4,yy+12.5,t,'ck')}</g>`;cx-=3}
    o+='</g>';
  });
  if(L.length>rows)o+=T(x+w-6,y+h+14,`lines ${s0+1}–${Math.min(L.length,s0+rows)} of ${L.length}`,'sm','end');
  return o;
}
function predBox(x,y,w,max){
  const cf=S.cfg,brs=P.prog.filter(I=>I.t==='B');let o='',h;
  if(cf.bp!=='2bit'){h=66;o+=T(x+10,y+20,'Always guesses')+T(x+10,y+38,cf.bp==='t'?'taken':'not taken')}
  else if(!brs.length){h=66;o+=T(x+10,y+20,'No branches in','dim')+T(x+10,y+38,'this program','dim')}
  else{const n=Math.min(max,brs.length);h=24+n*22+24;o+=T(x+10,y+16,'branch','sm')+T(x+w-10,y+16,'next guess','sm','end');
    brs.slice(0,n).forEach((I,i)=>{const v=S.pred[I.pc&15],yy=y+22+i*22,hot=S.predPc===I.pc||S.updPc===I.pc;
      if(hot)o+=`<rect class="hl" x="${x+2}" y="${yy}" width="${w-4}" height="20"/>`;
      o+=T(x+8,yy+15,`${hex(I.pc*4)} ${I.op}`)+T(x+w-8,yy+15,`${v>=2?'taken':w<175?'not':'not tkn'} ${'▮'.repeat(v)}${'▯'.repeat(3-v)}`,'r','end')})}
  o+=T(x+10,y+h-8,`${S.st.mis} of ${S.st.br} guesses wrong`,'sm');
  return {o:`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${h}"/>`+o,h};
}
const mapH=(fp,cols)=>Math.ceil((fp?REGS:REGS-1)/cols)*21.3;
function regMap(x,y,w,cols,fp){
  const cw=w/cols,lo=fp?REGS:1,n=fp?REGS:REGS-1,rows=Math.ceil(n/cols);let o=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${rows*21.3}"/>`;
  for(let r=lo;r<lo+n;r++){const i=r-lo,cx=x+(i%cols)*cw,cy=y+Math.floor(i/cols)*21.3,p=S.map[r],ren=p!==S.cmap[r],d=ren&&([...S.rob].reverse().find(e=>e.ins.rd===r&&e.pd===p)||S.pw[p]);
    if(i%cols)o+=`<line class="sep" x1="${cx}" y1="${cy}" x2="${cx}" y2="${cy+21.3}"/>`;
    const body=`<title>${RN(r)}: committed value ${fv(archVal(S,r),fp)} in ${PN(S.cmap[r])}${ren?`; newer instructions use ${PN(p)}${p===0?', which always holds 0':''}`:''}</title>${T(cx+5,cy+15,RN(r),'rk')}${T(cx+cw-5,cy+15,ren?`→${PN(p)}`:fv(archVal(S,r),fp),ren?'r':'','end')}`;
    o+=d?`<g class="${rowCls(d)}" data-id="${d.id}" data-k="reg" style="--h:${hue(d.id)}"><rect x="${cx+1}" y="${cy+1}" width="${cw-2}" height="19.3"/>${body}</g>`:`<g>${body}</g>`}
  for(let i=1;i<rows;i++)o+=`<line class="sep" x1="${x}" y1="${y+i*21.3}" x2="${x+w}" y2="${y+i*21.3}"/>`;
  return o;
}
const FN=()=>S.cfg.fprf||32,prfH=fp=>Math.ceil((fp?FN():S.cfg.prf)/8)*17;
function prfBox(x,y,w,fp){
  const lo=fp?S.cfg.prf:0,N=fp?FN():S.cfg.prf,cw=w/8,fr=new Set(fp?S.ffree:S.free),arch=new Set(S.cmap);let o=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${prfH(fp)}"/>`;
  for(let i=0;i<N;i++){const p=lo+i,cx=x+(i%8)*cw,cy=y+Math.floor(i/8)*17,d=S.pw[p];
    let cls='pa',tip=`${PN(p)}: holds ${VR(S.cmap.indexOf(p),S.prf[p])} (committed); count ${S.rc[p]||0}`;
    if(!d&&p&&arch.has(p))tip=`${PN(p)}: holds ${RN(S.cmap.indexOf(p))}’s starting value, ${fv(S.prf[p],isF(S.cmap.indexOf(p)))}, set before the program ran. It is freed when the first write to ${RN(S.cmap.indexOf(p))} commits; count ${S.rc[p]||0}`;
    if(fr.has(p)){cls='pf';tip=`${PN(p)}: free`}
    else if(!arch.has(p)&&d){cls=d.st==='WB'?'pd':'pp';tip=d.st==='WB'?`${PN(p)}: ${VR(d.ins.rd,d.val)} from #${d.id}, not committed yet`:`${PN(p)}: waiting for #${d.id} ${d.ins.op}`}
    const live=cls==='pp'||cls==='pd';
    if(p===0)tip='p0: x0’s register, always 0. A zero idiom points its result here.'+(S.map.some((q,r)=>r&&q===0)?` Now also used by ${[...Array(NA).keys()].filter(r=>r&&S.map[r]===0).map(RN).join(', ')}.`:'');
    o+=`<g class="pc ${cls}${live&&sel===d.id?' on':''}" data-p="${p}"${live?` data-id="${d.id}" style="--h:${hue(d.id)}"`:''}><title>${esc(tip)}</title><rect x="${cx+1.5}" y="${cy+1.5}" width="${cw-3}" height="14"/>${T(cx+cw/2,cy+12.5,p===0?'p0=0':PN(p),'','middle')}</g>`}
  return o;
}
function unitBox(g,x,y,w,h,c,short){
  const ops=S.units.filter(u=>u.cls===g.g).flatMap(u=>u.ops).sort((a,b)=>a.id-b.id),busy=S.units.some(u=>u.cls===g.g&&u.busy>c);
  let o=`<rect class="un" x="${x}" y="${y}" width="${w}" height="${h}"/>${ST(x+8,y+18,5,short?g.short:g.name,'ut')}`;
  if(!ops.length)o+=T(x+10,y+h-12,busy?'busy':'idle','sm');
  const n=short?1:2,more=ops.length>n,ow=(w-16)/n-4;
  ops.slice(0,n).forEach((d,j)=>{const ox=x+8+j*(ow+4),lab=`#${d.id} ${d.ins.op}`,bw=ow-lab.length*7.3-16;
    o+=`<g class="${rowCls(d)}" data-id="${d.id}" data-k="p" style="--h:${hue(d.id)}"><title>#${d.id} ${esc(d.ins.text)}: cycle ${Math.max(0,c-d.issueAt)} of ${d.lat}${d.note?' · '+esc(d.note):''}</title><rect x="${ox}" y="${y+h-26}" width="${ow}" height="20" rx="3"/>${T(ox+5,y+h-11.5,`#${d.id} ${d.ins.op}`)}${bw>=8?`<rect class="pgb" x="${ox+ow-bw-5}" y="${y+h-18}" width="${bw}" height="5"/><rect class="pg" x="${ox+ow-bw-5}" y="${y+h-18}" width="${bw*Math.min(1,Math.max(0,c-d.issueAt)/d.lat)}" height="5"/>`:''}</g>`});
  if(more)o+=short?T(x+10,y+33,`+${ops.length-n} more`,'sm'):T(x+w-6,y+18,`+${ops.length-n}`,'sm','end');
  return o;
}
/* commit: what the instructions retiring this cycle made permanent, then what the oldest one left is waiting for */
const CMH=50;
function commitBox(x,y,w){
  const c=S.cycle,cm=S.cm||[],n=Math.floor((w-16)/7.2);let o=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${CMH}"/>`;
  const eff=(d,long)=>{const I=d.ins,r=d.pd!=null?VR(I.rd,d.val):I.t==='S'?`${hex(d.addr)} = ${fv(d.sval,I.op==='fsw')}`:'';return long?`#${d.id} ${I.op}${r?' → '+r:' ✓'}${d.freed?`, frees ${PN(d.old)}`:d.zero?', via p0':d.elim?`, shares ${PN(d.pd)}`:I.t==='S'?' in memory':''}`:`#${d.id} ${r||I.op+' ✓'}`};
  if(S.excNow){const d=S.excNow.d;o+=`<g class="rw on" data-id="${d.id}" data-k="p"><rect x="${x+2}" y="${y+2}" width="${w-4}" height="24"/>${T(x+8,y+18.5,tr(`⚠ #${d.id} ${d.ins.op}: ${d.exc}`,n))}</g>`}
  else if(cm.length){const cw=(w-4)/cm.length,m=Math.floor((cw-10)/7.2);cm.forEach((d,i)=>o+=chip(d,x+2+i*cw,y+2,cw-2,24,tr(eff(d,cm.length===1),m)))}
  else o+=T(x+10,y+18.5,'nothing commits this cycle','dim');
  // the instructions committed so far, oldest on the left: always in program order
  const done=S.all.filter(d=>d.st==='C').sort((a,b)=>a.cAt-b.cAt||a.id-b.id),now=new Set(cm.map(d=>d.id));
  if(!done.length)o+=T(x+10,y+42,'committed so far: none yet','sm');
  else{let cx=x+w-6;const out=[];let k=done.length;
    const lab='committed:',lw=lab.length*6.1+8;
    while(k>0){const d=done[k-1],t='#'+d.id,cw=t.length*6.4+8,more=k-1?(`+${k-1} `).length*6.1+4:0;if(cx-cw-more<x+10+lw)break;cx-=cw;out.push([d,t,cx,cw]);cx-=2;k--}
    o+=T(x+10,y+42,lab,'sm');if(k)o+=T(cx-2,y+42,`+${k}`,'sm','end');
    for(const[d,t,px,cw]of out)o+=`<g class="rw${now.has(d.id)?' on':''}" data-id="${d.id}" data-k="p" style="--h:${hue(d.id)}"><title>#${d.id} ${esc(d.ins.text)}: committed in cycle ${d.cAt}</title><rect x="${px}" y="${y+31}" width="${cw}" height="15" rx="3"/>${T(px+4,y+42,t,'ck')}</g>`}
  return o;
}
function memRows(x,y,w){
  const c=S.cycle,lit={};let o='';
  for(const e of S.cacheEv)if(e.set!=null)lit[e.set+'.'+e.way]=e.k;
  S.cache.forEach((set,i)=>{const yy=y+i*18;o+=T(x,yy,`set ${i}`,'rk');set.forEach((v,j)=>{const cx=x+w*.27+j*w*.38,k=lit[i+'.'+j];
    if(k)o+=`<rect class="hl${k==='hit'||k==='store'?'':' nwb'}" x="${cx-4}" y="${yy-12.5}" width="${w*.38-4}" height="17"/>`;
    o+=T(cx,yy,v.v?hex(v.ln<<4)+(v.f>c?` ⧗${v.f}`:''):'—',v.v&&v.f>c?'hot':'')})});
  return o;
}
// one line per cache event this cycle, in plain words
function cacheLines(){
  return S.cacheEv.map(e=>e.k==='hit'?`#${e.id} ${hex(e.addr)}: hit = ${fv(e.val)}`:e.k==='miss'?`#${e.id} ${hex(e.addr)}: miss, due c${e.arrive}`:e.k==='wait'?`#${e.id} ${hex(e.addr)}: waits, c${e.arrive}`:e.k==='fill'?`line ${hex(e.ln<<4)} arrived`:e.k==='store'?`#${e.id} ${e.op} ${hex(e.addr)} = ${fv(e.val)}`:`#${e.id} ${hex(e.addr)} = ${fv(e.val)} from #${e.from}`);
}
const robFmt=(cols,c)=>d=>{const w=isWait(d,c),m=MARK[d.st]||(w?'…':'○');return[cols===1?`#${d.id} ${d.ins.text}`:cols===2?`#${d.id} ${d.ins.op}`:`#${d.id}`,cols===1?(d.st==='WB'?(d.exc?'error':'done'):d.st==='EX'?'run':w?'wait':'ready'):(d.exc&&d.st==='WB'?'⚠':m),w]};
const G3=[{g:'alu',x:90,w:200,rs:'integer',name:'Integer units ×2',short:'Integer'},{g:'mul',x:330,w:180,rs:'mul / div',name:'Multiply / divide',short:'Mul / div'},{g:'mem',x:550,w:190,rs:'load / store',name:'Load / store unit',short:'Ld / st'}];
const G4=[{g:'alu',x:90,w:150,rs:'integer',name:'Integer ×2',short:'Integer'},{g:'mul',x:258,w:136,rs:'mul / div',name:'Mul / div',short:'Mul/div'},{g:'fp',x:412,w:156,rs:'floating point',name:'Floating point',short:'FP'},{g:'mem',x:586,w:154,rs:'load / store',name:'Load / store',short:'Ld / st'}];
const Gs=()=>P&&P.fp?G4:G3;

/* load queue and store queue: every load or store in flight, oldest first, from rename until it commits */
const QRn=()=>Math.min(S.cfg.lsq||3,4),QHn=()=>22+QRn()*17+18,hasLS=()=>P.prog.some(I=>I&&(I.t==='L'||I.t==='S'));
function lsqBox(x,y,w,kind){
  const c=S.cycle,QR=QRn(),QH=QHn(),L=S.rob.filter(d=>d.ins.t===kind),st=kind==='S',n=Math.floor((w-16)/7.2),max=S.cfg.lsq||0;let flag=0;
  let o=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${QH}"/>`+T(x+10,y+17,st?'Store queue':'Load queue','ut')+T(x+w-8,y+17,max?`${L.length} of ${max}`:`${L.length} in flight`,'sm'+(max&&L.length>=max?' hot':''),'end');
  for(let i=0;i<QR;i++)o+=`<line class="sep" x1="${x}" y1="${y+22+i*17}" x2="${x+w}" y2="${y+22+i*17}"/>`;
  const SRCN={st:'',hit:' ← L1',miss:' ← memory',wait:' ← memory'};
  L.slice(0,QR).forEach((d,i)=>{const I=d.ins,f=I.op[0]==='f';let rt,dim=false;
    if(d.addr==null){const m=/store #(\d+)/.exec(d.wait||'');rt=!st&&m?`waits for #${m[1]}`:'address ?';dim=true}
    else if(d.exc)rt='bad address';
    else if(st)rt=`${hex(d.addr)} = ${fv(d.sval,f)}`;
    else{rt=`${hex(d.addr)}`+(d.st==='EX'?'':` = ${fv(d.val,f)}`)+(d.fromSt?` ← sw #${d.fromSt}`:SRCN[d.lsrc]||'');
      const ah=(d.past||[]).filter(k=>{const e=S.all[k-1];return e&&e.st!=='X'&&e.addr==null});if(ah.length){rt+=' ⚑';flag=1}}
    o+=chip(d,x+1,y+23+i*17,w-2,15,`#${d.id} ${I.op}`,tr(rt,n-String(d.id).length-6),'q',dim?' dm':'');
  });
  // the bottom line says what this queue did this cycle, in words
  const ev=S.cacheEv.filter(e=>e.id&&S.all[e.id-1]?.ins.t===kind);let say='',hot=1;
  const e0=ev[0];
  if(e0){const op=S.all[e0.id-1].ins.op;say=e0.k==='fwd'?`#${e0.id} ${op} gets ${fv(e0.val)} from sw #${e0.from}`:e0.k==='hit'?`#${e0.id} ${op}: L1 data cache hit`:e0.k==='miss'?`#${e0.id} ${op}: L1 miss, reads memory`:e0.k==='wait'?`#${e0.id} ${op}: line already coming`:`#${e0.id} ${op} writes ${fv(e0.val)} to memory`}
  else if(st&&L.some(d=>d.ev[c]==='I'))say=`#${L.find(d=>d.ev[c]==='I').id} sw: address and data known`;
  else if(S.renStall===(st?'store':'load')+' queue full')say='full, so rename waits';
  else{hot=0;const more=L.length-QR;say=more>0?`+${more} more`:flag?'⚑ went ahead of an unknown store':!L.length?'empty':st?'writes memory at commit':'data from a store or the cache'}
  o+=T(x+10,y+QH-6,tr(say,Math.floor((w-16)/(hot?7:6.3))),'sm'+(hot?' hot':L.length?'':' dim'));
  return o;
}
/* PC register: where fetch reads next, and why it holds that value */
const PCH=62,ICH=22+4*16+20;
function pcWhy(){
  const g=S.fGot,L=g.at(-1),R=S.redir,n=g.length,inc=`+${n*4}: read ${n} instruction${n>1?'s':''}`;
  if(S.excNow)return ['exception',S.excNow.h!=null?`→ handler at ${hex(S.excNow.h*4)}`:'fetching stops'];
  if(R){const w=R.replay?'load replay':R.jdec?'decode found a jump':S.all[R.by-1]?.ins.t==='RT'?'ret guessed wrong':'branch guessed wrong';return [w,n?`→ ${hex(R.to*4)}, then ${L.predT?'guessed jump':'+'+n*4}`:`→ set to ${hex(R.to*4)}`]}
  if(!n)return !S.cycle?['start of the program','']:S.pc>=P.prog.length?['end of the program','nothing left to fetch']:['unchanged:','fetch is stalled'];
  if(!L.predT)return [inc,''];
  const I=L.ins,at=`${I.op} at ${hex(I.pc*4)}`,to=`→ jumps to ${hex(L.predNext*4)}`;
  return I.t==='B'?[`${at} guessed taken`,to]:I.t==='RT'?[L.rasSrc==='ras'?'ret: from the return stack':'ret: last time’s target',to]:[`${at}: in the BTB`,to];
}
function pcBox(x,y,w){
  const g=S.fGot,R=S.redir,hot=!!(R||S.excNow||(g.length&&g.at(-1).predT)),[a,b]=pcWhy(),m=Math.floor((w-16)/6.2);
  return `<rect class="bx" x="${x}" y="${y}" width="${w}" height="${PCH}"/>`+T(x+10,y+23,S.done?'—':hex(S.pc*4),'pcv')+T(x+w-8,y+20,'next to fetch','sm','end')+T(x+10,y+40,tr(a,m),'sm'+(hot?' hot':''))+T(x+10,y+55,tr(b||(g.length?`this cycle read ${hex(S.fPc0*4)}`:''),m),'sm'+(hot&&b?' hot':' dim'));
}
/* L1 instruction cache, perfect: the 16-byte line (4 instructions) the PC pointed into this cycle */
function icBox(x,y,w){
  const g=S.fGot,read=new Map(g.map(d=>[d.ins.pc,d])),p0=g.length?S.fPc0:Math.min(S.pc,Math.max(0,P.prog.length-1)),b=p0&~3,n=Math.floor((w-16)/7.2);
  let o=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${ICH}"/>`+T(x+10,y+17,`line ${hex(b*4)}–${hex(b*4+12)}`,'sm')+T(x+w-8,y+17,`perfect · ${S.st.ifetch||0} reads, all hits`,'sm','end');
  o+=`<line class="sep" x1="${x}" y1="${y+22}" x2="${x+w}" y2="${y+22}"/>`;
  for(let i=0;i<4;i++){const pc=b+i,I=P.prog[pc],yy=y+24+i*16,d=read.get(pc);
    if(!I){o+=T(x+10,yy+12,`${hex(pc*4)}  (past the end)`,'dim');continue}
    if(d)o+=chip(d,x+2,yy,w-4,15,`${hex(pc*4)}  ${I.text}`,`◀ read as #${d.id}`,'ic');
    else o+=T(x+10,yy+12,tr(`${hex(pc*4)}  ${I.text}`,n),'dim')}
  const more=g.filter(d=>(d.ins.pc&~3)!==b);
  o+=T(x+10,y+ICH-6,!g.length?'nothing read this cycle':more.length?`and ${more.length} more from line ${hex((more[0].ins.pc&~3)*4)}`:'every fetch hits: no waiting','sm'+(g.length?'':' dim'));
  return o;
}
/* branch target buffer: which addresses hold a branch or jump, and where it goes */
function btbBox(x,y,w){
  const n=S.cfg.btb,rh=16;let o='';
  if(!n){const h=48;return {o:`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${h}"/>`+T(x+10,y+20,'Perfect: fetch knows')+T(x+10,y+38,'every branch and jump'),h}}
  // up to 8 entries are drawn as slots; a bigger buffer lists only the entries in use
  const used=S.btb.map((e,k)=>e?k:-1).filter(k=>k>=0),ks=n<=8?[...Array(n).keys()]:used.slice(0,8),rows=Math.max(ks.length,n<=8?n:2);
  const h=22+rows*rh+(n>8?22:6),hot=new Set(S.btbHot),nw=new Set(S.btbNew);
  o+=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${h}"/>`+T(x+8,y+15,'address','sm')+T(x+w-8,y+15,'goes to','sm','end');
  if(n>8){o+=T(x+8,y+h-8,`${used.length} of ${n} entries in use`,'sm');if(!used.length)o+=T(x+8,y+33,'empty','dim')}
  for(const[i,k]of ks.entries()){const e=S.btb[k],yy=y+20+i*rh;
    if(nw.has(k))o+=`<rect class="hl nwb" x="${x+2}" y="${yy}" width="${w-4}" height="${rh-1}"/>`;else if(hot.has(k)&&e)o+=`<rect class="hl" x="${x+2}" y="${yy}" width="${w-4}" height="${rh-1}"/>`;
    o+=e?T(x+8,yy+12,`${hex(e.pc*4)} ${e.op}`)+T(x+w-8,yy+12,e.op==='ret'&&S.cfg.ras?'use stack':e.target==null?'unknown':hex(e.target*4),'r','end'):T(x+8,yy+12,'—','dim')}
  return {o,h};
}
/* return address stack: top entry first, each showing the instruction a ret will go back to */
function rasBox(x,y,w){
  const n=S.cfg.ras,rh=17;
  if(!n){const h=48;return {o:`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${h}"/>`+T(x+10,y+20,'Off: ret guesses where')+T(x+10,y+38,'it went last time'),h}}
  const st=[...S.ras].reverse(),rows=Math.max(1,st.length),h=22+rows*rh+22,ev=S.rasEv.at(-1),nc=Math.floor((w-16)/7.2);
  let o=`<rect class="bx" x="${x}" y="${y}" width="${w}" height="${h}"/>`+T(x+8,y+15,'ret goes back to','sm')+T(x+w-8,y+15,`${st.length} of ${n}`,'sm','end');
  if(!st.length)o+=T(x+8,y+34,'empty','dim');
  st.forEach((p,i)=>{const yy=y+20+i*rh,I=S.P.prog[p];
    if(i===0)o+=`<rect class="hl${ev?.k==='push'?' nwb':''}" x="${x+2}" y="${yy}" width="${w-4}" height="${rh-1}"/>`;
    o+=T(x+8,yy+12.5,tr(`↩ ${hex(p*4)} ${I?I.text:'(end)'}`,nc))});
  const say=!ev?'':ev.k==='push'?`#${ev.id} call pushed ${hex(ev.v*4)}${ev.lost!=null?'; oldest lost':''}`:ev.k==='pop'?`#${ev.id} ret popped ${hex(ev.v*4)}`:`#${ev.id} ret: stack empty`;
  o+=T(x+8,y+h-8,tr(say,nc+2),'sm hot');
  return {o,h};
}
/* slots of the fetch group that were read but dropped because they sit behind a taken jump or branch */
function dropRows(x,y,w,rh){
  if(!S.fdrop.length)return '';
  const lab=S.fdropWhy==='redirect'?'thrown away':'dropped',why=S.fdropWhy==='redirect'?'Read on the old path while decode was redirecting fetch, so thrown away':S.fdropWhy==='jump'?'Read with the fetch group, but behind a jump, so dropped before decode':'Read with the fetch group, but behind a branch guessed taken, so dropped before decode',base=S.fl.length&&S.fl[0].ev[S.cycle]==='F'?S.fl.length:0;
  const n=Math.floor((w-14)/7.2);
  return S.fdrop.map((I,i)=>{const yy=y+(base+i)*rh+1;return `<g class="dp"><title>${why}</title><rect x="${x+1}" y="${yy}" width="${w-2}" height="${rh-2}" rx="3"/>${T(x+6,yy+rh/2+3.5,tr(`✕ ${I.text}`,n-lab.length-3))}${T(x+w-6,yy+rh/2+3.5,lab,'r','end')}</g>`}).join('');
}
/* ---------- wide layout, modelled on the textbook figure ---------- */
function diagramH(){
  const c=S.cycle,cf=S.cfg,A=S.act,any=p=>[...A].some(a=>a.startsWith(p)),G=Gs(),fp=P.fp;
  const rh=17,b0=62,top=b0+ICH+46,fh=Math.max(2,cf.w)*22;
  const cols=cf.rob<=8?1:cf.rob<=16?2:4,per=Math.ceil(cf.rob/cols),rrh=Math.min(18,148/per),rw=240/cols,robB=top+per*rrh;
  const comY=Math.max(robB,top+fh)+34,regY=Math.max(comY+CMH+34,top+fh+48+Math.max(2,cf.w)*22+44),prfY=regY+64+34,prfI=prfY+prfH(),fmY=prfI+46,fpY=fmY+mapH(1,4)+34,prfB=fp?fpY+prfH(1):prfI;
  const bb=btbBox(64,top+184,166),rsY=top+184+bb.h+32,rb=rasBox(64,rsY,166);
  const opY=Math.max(prfB+40,rsY+rb.h+36),opnY=opY+16,cfY=opY+32,rsTop=opY+54,rsH=cf.iq*rh,uTop=rsTop+rsH+38,uH=52,cdbY=uTop+uH+30;
  const cdb=A.has('cdb'),mis=A.has('mis')&&!S.redir?.early,exc=A.has('exc');
  let o=DEFS;
  // 7 write back: the common data bus runs along the bottom into the physical registers, up the left into the reorder buffer, and across into every station
  o+=W(`26,${cdbY} 760,${cdbY} 760,${prfB+2}`,cdb)+W(`26,${cdbY} 26,18 960,18 960,${top-2}`,cdb)+W(`26,${cfY} 712,${cfY}`,cdb,false);
  // branch result back to the predictor; exception flush back to fetch
  o+=W(`${G[0].x},${uTop+30} 52,${uTop+30} 52,${top+144} 110,${top+144} 110,${top+124}`,A.has('br'),true,mis?'mis':'');
  if(exc)o+=W(`740,${comY+15} 706,${comY+15} 706,${top+fh+16} 335,${top+fh+16} 335,${top+fh+2}`,true,true,'mis');
  if(A.has('jdec'))o+=W(`520,${top+fh} 520,${top+fh+12} 400,${top+fh+12} 400,${top+fh+2}`,true,true,'mis')+T(528,top+fh+24,`decode found a ${{C:'call',RT:'return'}[S.all[S.redir.by-1].ins.t]||'jump'}`,'sm hot');
  else if(A.has('ebr')){const m=S.redir?.early;o+=W(`520,${top+fh} 520,${top+fh+12} 400,${top+fh+12} 400,${top+fh+2}`,true,true,m?'mis':'')+T(528,top+fh+24,m?'decode found a wrong guess':'beq / bne checked in decode','sm hot')}
  {const g=S.fGot,gs=!!(g.length&&g.at(-1).predT);
   o+=W(`180,${top} 180,${b0+PCH+2}`,gs)+T(186,top-28,gs?'guess':'','sm hot');
   o+=`<text x="40" y="${b0-14}" class="lb">PC</text>`+pcBox(40,b0,160)+W(`200,${b0+31} 238,${b0+31}`,A.has('fetch'));
   o+=`<text x="240" y="${b0-14}" class="lb">L1 instruction cache</text>`+icBox(240,b0,420)+W(`400,${b0+ICH} 400,${top-2}`,A.has('fetch'))+T(392,top-22,A.has('fetch')?'instructions':'','sm hot','end')}
  o+=W(`430,${top+fh/2} 468,${top+fh/2}`,S.dl.some(d=>d.ev[c]==='D'));
  // 3 rename & dispatch: a box under decode, with wires out to the reorder buffer, the register map and the operation bus
  const py=top+fh+48,rnL=S.all.filter(d=>d.ev[c]==='R'),rnN=Math.max(2,cf.w),rnB=py+rnN*22,yR=Math.min(py+12,robB-10),yM=rnB-10;
  o+=W(`640,${top+fh} 640,${py-2}`,rnL.length)+W(`520,${rnB} 520,${opY}`,any('op:'),false)+W(`120,${opY} ${G.at(-1).x+Math.round(G.at(-1).w*.2)},${opY}`,any('op:'),false);
  o+=W(`690,${yR===py+12?yR:py+12} 712,${yR===py+12?yR:py+12} 712,${yR} 738,${yR}`,rnL.length)+W(`690,${yM} 726,${yM} 726,${yM<regY?regY-2:regY+62}`,rnL.some(d=>d.pd!=null));
  o+=W(`840,${prfB} 840,${opnY}`,any('opnd:'),false)+W(`170,${opnY} 840,${opnY}`,any('opnd:'),false);
  o+=W(`860,${robB} 860,${comY-2}`,A.has('commit')||A.has('store')||exc)+W(`860,${comY+CMH} 860,${regY-2}`,A.has('commit'))+W(`860,${regY+64} 860,${prfY-2}`,any('op:'));
  o+=W(`980,${comY+15} 992,${comY+15} 992,${rsTop+16} 982,${rsTop+16}`,A.has('store'));
  for(const g of G){const m=g.x+g.w-20;
    const q=f=>g.x+Math.round(g.w*f);
    o+=W(`${q(.2)},${opY} ${q(.2)},${rsTop-2}`,A.has('op:'+g.g))+W(`${q(.45)},${opnY} ${q(.45)},${rsTop-2}`,A.has('opnd:'+g.g))+W(`${q(.72)},${cfY} ${q(.72)},${rsTop-2}`,cdb);
    o+=W(`${m},${rsTop+rsH} ${m},${uTop-2}`,A.has('iss:'+g.g))+W(`${m},${uTop+uH} ${m},${cdbY}`,A.has('cdb:'+g.g),false)}
  {const isd=k=>S.all.some(d=>d.ins.t===k&&d.ev[c]==='I');
   if(hasLS()){const QH=QHn();o+=W(`740,${uTop+14} 760,${uTop+14} 760,${rsTop+QH/2} 778,${rsTop+QH/2}`,isd('S'))+W(`740,${uTop+36} 768,${uTop+36} 768,${rsTop+QH+22+QH/2} 778,${rsTop+QH+22+QH/2}`,isd('L'))}
   else o+=W(`740,${uTop+26} 778,${rsTop+60}`,A.has('mem')||A.has('store'))}
  // labels on the wires
  {const [l1,l2]=S.redir?.replay?['load replay:','fetch it again']:mis?['wrong guess:','redirect fetch']:['branch result',''];o+=T(116,top+(l2?134:140),l1,'sm'+(mis?' hot':''))+(l2?T(116,top+147,l2,'sm hot'):'')}
  if(exc)o+=T(345,top+fh+12,'exception: flush and redirect fetch','sm hot');
  o+=ST(486,py-10,3,'Rename & dispatch')+stack(486,py,204,rnN,22,rnL,d=>[`#${d.id} ${d.ins.op}`,d.zero?`zero: ${RN(d.ins.rd)} → p0`:d.elim?`copy: ${RN(d.ins.rd)} → ${PN(d.pd)}`:d.pd!=null?`${RN(d.ins.rd)} → ${PN(d.pd)}`:'no result',false]);
  if(S.renStall)o+=T(492,py+rnN*22+14,'stalled: '+S.renStall,'sm hot');
  o+=T(530,opY-6,'to stations','sm')+T(124,opY-6,'operation bus','sm')+T(848,opnY+4,'operand buses','sm');
  o+=`<text x="30" y="${cdbY+24}" class="lb"><tspan class="num">7</tspan> Write back · common data bus</text>`+T(766,prfB+22,'results','sm');
  o+=T(868,regY-12,'commit map','sm')+T(868,prfY-12,'look up','sm');
  o+=`<text class="sm" text-anchor="middle" transform="translate(996 ${(comY+rsTop)/2+40}) rotate(90)">store data</text>`;
  // branch predictor, program
  o+=`<text x="40" y="${top-14}" class="lb">Branch predictor</text>`+predBox(40,top,160,4).o;
  o+=`<text x="64" y="${top+176}" class="lb">Branch target buffer</text>`+bb.o;
  o+=`<text x="64" y="${rsY-8}" class="lb">Return address stack</text>`+rb.o;
  o+=`<text x="240" y="${py-10}" class="lb">Program</text>`+codeBox(240,py,232,opY-40-py);
  // 1 fetch, 2 decode
  o+=ST(240,top-14,1,'Fetch');
  o+=stack(240,top,190,Math.max(2,cf.w),22,S.fl,d=>[`#${d.id} ${d.ins.text}`,ftag(d),!!d.wait])+dropRows(240,top,190,22);
  o+=ST(470,top-14,2,'Decode')+stack(470,top,190,Math.max(2,cf.w),22,S.dl,d=>[`#${d.id} ${d.ins.text}`,'',!!d.wait]);
  // reorder buffer, 8 commit, register map, physical registers
  o+=`<text x="740" y="${top-14}" class="lb">Reorder buffer <tspan class="sm">${S.rob.length} of ${cf.rob}</tspan></text>`;
  for(let k=0;k<cols;k++)o+=stack(740+k*rw,top,rw,per,rrh,S.rob.slice(k*per,(k+1)*per),robFmt(cols,c),'rob');
  if(S.rob.length)o+=`<text x="736" y="${top+Math.min(rrh,18)/2+4}" class="sm hot" text-anchor="end"><title>The oldest instruction: the only one that can commit next</title>oldest ▶</text>`;
  o+=ST(740,comY-8,8,'Commit')+commitBox(740,comY,240);
  o+=`<text x="692" y="${regY+18}" class="lb" text-anchor="end">Register map</text>`+T(692,regY+34,'x → physical','sm','end')+regMap(700,regY,280,5);
  o+=`<text x="692" y="${prfY+14}" class="lb" text-anchor="end">Physical registers</text>`+T(692,prfY+30,`${S.free.length} of ${cf.prf} free`,'sm','end')+prfBox(700,prfY,280);
  if(fp){o+=`<text x="692" y="${fmY+18}" class="lb" text-anchor="end">FP register map</text>`+T(692,fmY+34,'f → FP physical','sm','end')+regMap(700,fmY,280,4,1);
    o+=W(`860,${fmY+mapH(1,4)} 860,${fpY-2}`,any('op:fp'))+`<text x="692" y="${fpY+14}" class="lb" text-anchor="end">FP physical registers</text>`+T(692,fpY+30,`${S.ffree.length} of ${FN()} free`,'sm','end')+prfBox(700,fpY,280,1)}
  // 4 issue, 5 execute
  for(const g of G){
    o+=stack(g.x,rsTop,g.w,cf.iq,rh,S.iq.filter(d=>grp(d.ins)===g.g),d=>[`#${d.id} ${d.ins.text}`,isWait(d,c)?'wait':'ready',isWait(d,c)]);
    o+=`<text x="${g.x}" y="${rsTop+rsH+16}" class="sm"><tspan class="num">4</tspan> Issue: ${esc(g.rs)}</text>`+unitBox(g,g.x,uTop,g.w,uH,c);
  }
  // 6 memory
  o+=ST(780,rsTop-10,6,'Memory');
  const lsq=hasLS(),QH=QHn(),cT=lsq?rsTop+2*QH+48:rsTop;
  if(lsq){const lq=rsTop+QH+22,fw=S.cacheEv.some(e=>e.k==='fwd');o+=lsqBox(780,rsTop,200,'S')+lsqBox(780,lq,200,'L')+W(`830,${rsTop+QH} 830,${lq-2}`,fw)+(fw?T(838,lq-7,'store → load','sm hot'):'')+W(`880,${lq+QH} 880,${cT-2}`,A.has('mem'))+W(`940,${rsTop+QH} 940,${lq-4}`,A.has('store'),false)+W(`940,${lq+QH} 940,${cT-2}`,A.has('store'))}
  const cl=cacheLines(),mT=cT+184,fly=[...S.cache.flat().filter(w=>w.v&&w.fill&&w.f>c).map(w=>w.ln),...S.cacheEv.filter(e=>e.k==='fill').map(e=>e.ln)];
  o+=`<rect class="bx" x="780" y="${cT}" width="200" height="146"/>`+T(790,cT+18,'L1 data cache','ut')+T(970,cT+18,`${S.st.hit} hit · ${S.st.miss} miss`,'sm','end')+memRows(790,cT+38,190);
  o+=`<line class="sep" x1="780" y1="${cT+108}" x2="980" y2="${cT+108}"/>`+(cl.length?cl.slice(0,2).map((t,i)=>T(788,cT+124+i*16,tr(t,27),'cev hot')).join(''):T(788,cT+124,'no access','cev dim'));
  // lines travel up from main memory into the cache; committed stores go down into memory
  o+=W(`880,${mT} 880,${cT+148}`,fly.length>0)+T(874,cT+170,S.cacheEv.some(e=>e.k==='fill')?'line arrives':fly.length?'line on its way':'','sm hot','end')+W(`940,${cT+148} 940,${mT}`,A.has('store'))+T(946,cT+170,A.has('store')?'store':'','sm hot');
  const mk=Object.keys(S.mem).map(Number).sort((a,b)=>a-b),mr=Math.max(2,Math.min(4,Math.ceil(mk.length/2)));
  o+=`<rect class="bx" x="780" y="${mT}" width="200" height="${mr*19+30}"/>`+T(790,mT+18,'Main memory','ut')+T(970,mT+18,mk.length>8?`${mk.length} words`:'','sm','end');
  mk.slice(0,8).forEach((a,i)=>{const x=790+(i%2)*96,y=mT+38+Math.floor(i/2)*19;const tc=S.touch[a];if(tc&&tc.c===c&&tc.k==='w')o+=`<rect class="hl" x="${x-5}" y="${y-13}" width="94" height="17"/>`;else if(fly.includes(a>>4))o+=`<rect class="hl nwb" x="${x-5}" y="${y-13}" width="94" height="17"/>`;o+=T(x,y,hex(a),'rk')+T(x+86,y,String(S.mem[a]),'','end')});
  if(!mk.length)o+=T(790,mT+38,'empty','dim');
  return {o,w:1010,h:Math.max(cdbY+40,mT+mr*19+44)};
}

/* ---------- narrow layout for phones: the same parts, top to bottom ---------- */
function diagramV(){
  const c=S.cycle,cf=S.cfg,A=S.act,any=p=>[...A].some(a=>a.startsWith(p)),X=10,Wd=340,G=Gs(),nG=G.length,mi=nG-1;let y=22,o=DEFS;
  const head=(n,name,sub)=>{o+=ST(X,y,n,name)+(sub?T(X+Wd,y,sub,'sm','end'):'');y+=8};
  const down=(on,x=180,len=20)=>{o+=W(`${x},${y+2} ${x},${y+len}`,on);y+=len+14};
  head(0,'Program',S.done?'done':'');o+=codeBox(X,y,Wd,6*18+6);y+=6*18+6+(P.prog.length>6?24:10);
  head(0,'Branch predictor');const pb=predBox(X,y,Wd,3);o+=pb.o;y+=pb.h+26;
  head(0,'Branch target buffer',S.cfg.btb?`${S.st.btbHit} of ${S.st.btbLook} found`:'');const bb=btbBox(X,y,Wd);o+=bb.o;y+=bb.h+26;
  head(0,'Return address stack');const rb=rasBox(X,y,Wd);o+=rb.o;y+=rb.h;down(!!(S.fGot.length&&S.fGot.at(-1).predT));
  head(0,'PC','next instruction to fetch');o+=pcBox(X,y,Wd);y+=PCH;down(A.has('fetch'));
  head(0,'L1 instruction cache');o+=icBox(X,y,Wd);y+=ICH;down(A.has('fetch'));
  head(1,'Fetch');o+=stack(X,y,Wd,Math.max(2,cf.w),22,S.fl,d=>[`#${d.id} ${d.ins.text}`,ftag(d),!!d.wait])+dropRows(X,y,Wd,22);y+=Math.max(2,cf.w)*22;down(S.dl.some(d=>d.ev[c]==='D'));
  head(2,'Decode');o+=stack(X,y,Wd,Math.max(2,cf.w),22,S.dl,d=>[`#${d.id} ${d.ins.text}`,'',!!d.wait]);y+=Math.max(2,cf.w)*22;
  const rnL=S.all.filter(d=>d.ev[c]==='R'),rnN=Math.max(2,cf.w);down(rnL.length,180,14);
  head(3,'Rename & dispatch',`${S.free.length} free physical registers`);
  o+=stack(X,y,Wd,rnN,22,rnL,d=>[`#${d.id} ${d.ins.text}`,d.zero?'zero → p0':d.elim?`copy → ${PN(d.pd)}`:d.pd!=null?`${RN(d.ins.rd)} → ${PN(d.pd)}`:'no result',false]);y+=rnN*22;
  o+=T(X+4,y+14,S.renStall?'stalled: '+S.renStall:rnL.length?'each gets a reorder buffer slot and a station':'',S.renStall?'sm hot':'sm');y+=20;down(any('op:'),180,14);
  const cw=(Wd-8*(nG-1))/nG,cx=i=>X+i*(cw+8);
  o+=W(`${cx(0)+cw/2},${y+4} ${cx(mi)+cw/2},${y+4}`,any('op:'),false);G.forEach((g,i)=>o+=W(`${cx(i)+cw/2},${y+4} ${cx(i)+cw/2},${y+22}`,A.has('op:'+g.g)));y+=38;
  head(4,'Issue · reservation stations');
  G.forEach((g,i)=>{o+=T(cx(i),y+6,g.short,'sm');o+=stack(cx(i),y+12,cw,cf.iq,18,S.iq.filter(d=>grp(d.ins)===g.g),d=>[`#${d.id} ${d.ins.op}`,'',isWait(d,c)])});
  y+=12+cf.iq*18;G.forEach((g,i)=>o+=W(`${cx(i)+cw/2},${y+2} ${cx(i)+cw/2},${y+22}`,A.has('iss:'+g.g)));y+=26;
  G.forEach((g,i)=>o+=unitBox(g,cx(i),y,cw,60,c,true));y+=60;
  // 6 memory hangs off the load / store unit
  o+=W(`${cx(mi)+cw/2},${y} ${cx(mi)+cw/2},${y+18}`,A.has('mem')||A.has('store'));
  const k0=1,mx0=cx(k0),mw=X+Wd-mx0;let my=y+20;
  if(hasLS()){const QH=QHn(),fw=S.cacheEv.some(e=>e.k==='fwd');o+=lsqBox(mx0,my,mw,'S');o+=W(`${mx0+mw*.3},${my+QH} ${mx0+mw*.3},${my+QH+16}`,fw)+(fw?T(mx0+mw*.3+8,my+QH+13,'store → load','sm hot'):'')+W(`${mx0+mw*.75},${my+QH} ${mx0+mw*.75},${my+QH+18}`,A.has('store'),false);my+=QH+18;o+=lsqBox(mx0,my,mw,'L');o+=W(`${mx0+mw/2},${my+QH} ${mx0+mw/2},${my+QH+16}`,A.has('mem')||A.has('store'));my+=QH+18}
  const cl=cacheLines(),mh=130;o+=`<rect class="bx" x="${mx0}" y="${my}" width="${mw}" height="${mh}"/>`+ST(mx0+8,my+17,6,'L1 data cache','ut')+T(mx0+mw-8,my+17,`${S.st.hit} hit · ${S.st.miss} miss`,'sm','end')+memRows(mx0+8,my+36,mw-16);
  o+=`<line class="sep" x1="${mx0}" y1="${my+96}" x2="${mx0+mw}" y2="${my+96}"/>`+(cl.length?cl.slice(0,2).map((t,i)=>T(mx0+6,my+111+i*14,tr(t,Math.floor((mw-12)/6.9)),'cev hot')).join(''):T(mx0+6,my+111,'no access','cev dim'));
  G.slice(0,k0).forEach((g,i)=>o+=W(`${cx(i)+cw/2},${y} ${cx(i)+cw/2},${my+mh+16}`,A.has('cdb:'+g.g),false));
  y=my+mh+16;o+=W(`${X},${y} ${X+Wd},${y}`,A.has('cdb'),false)+W(`${mx0+mw/2},${my+mh} ${mx0+mw/2},${y}`,G.slice(k0).some(g=>A.has('cdb:'+g.g)),false);
  y+=20;o+=ST(X,y,7,'Write back · common data bus');y+=4;down(A.has('cdb'),180,16);
  const cols=cf.rob<=8?1:cf.rob<=16?2:4,per=Math.ceil(cf.rob/cols),rw=Wd/cols;
  head(0,'Reorder buffer',`oldest first · ${S.rob.length} of ${cf.rob}`);for(let k=0;k<cols;k++)o+=stack(X+k*rw,y,rw,per,18,S.rob.slice(k*per,(k+1)*per),robFmt(cols,c),'rob');y+=per*18;down(A.has('commit')||A.has('exc'));
  head(8,'Commit');o+=commitBox(X,y,Wd);y+=CMH;down(A.has('commit'));
  head(0,'Register map','x → physical');o+=regMap(X,y,Wd,5);y+=64+26;
  head(0,'Physical registers',`${S.free.length} of ${cf.prf} free`);o+=prfBox(X,y,Wd);y+=prfH()+12;
  if(P.fp){y+=14;head(0,'FP register map','f → FP physical');o+=regMap(X,y,Wd,4,1);y+=mapH(1,4)+26;
    head(0,'FP physical registers',`${S.ffree.length} of ${FN()} free`);o+=prfBox(X,y,Wd,1);y+=prfH(1)+12}
  return {o,w:360,h:y};
}

/* ---------- moving rows: each instruction slides from where it was ---------- */
function snapPos(){
  const m=new Map(),svg=$('dia');
  for(const g of svg.querySelectorAll('g[data-k]')){const k=g.dataset.k;if(k!=='p'&&k!=='rob')continue;const b=g.getBBox(),e=m.get(g.dataset.id)||{};e[k]={x:b.x,y:b.y};m.set(g.dataset.id,e)}
  for(const g of svg.querySelectorAll('g.cl[data-pc]')){const b=g.getBBox();m.set('pc'+g.dataset.pc,{x:b.x+40,y:b.y})}
  return m;
}
function flip(m,dur){
  const moves=[];
  for(const g of $('dia').querySelectorAll('g[data-k]')){const k=g.dataset.k;if(k!=='p'&&k!=='rob')continue;
    const e=m.get(g.dataset.id);let f=e&&(e[k]||e.p||e.rob);
    if(!f&&k==='p'){const d=S.all[g.dataset.id-1];f=d&&m.get('pc'+d.ins.pc)}
    if(!f)continue;const b=g.getBBox(),dx=f.x-b.x,dy=f.y-b.y;if(Math.abs(dx)+Math.abs(dy)<1)continue;
    g.style.transition='none';g.style.transform=`translate(${dx}px,${dy}px)`;moves.push(g)}
  if(!moves.length)return;
  $('dia').getBoundingClientRect();
  requestAnimationFrame(()=>requestAnimationFrame(()=>{for(const g of moves){g.style.transition=`transform ${dur}ms cubic-bezier(.3,.7,.3,1)`;g.style.transform=''}}));
}

/* ---------- hover to trace: inputs and the instructions that use the result ---------- */
/* draw only the diagram again (used to scroll the program box to a hovered line) */
function redrawDia(){const r=vert?diagramV():diagramH();$('dia').setAttribute('viewBox',`0 0 ${r.w} ${r.h}`);$('dia').innerHTML=r.o}
function trace(){
  const id=hov??sel;
  for(const e of document.querySelectorAll('.tA,.tP,.tC'))e.classList.remove('tA','tP','tC');
  const d=id&&S.all[id-1];
  for(const el of [$('dia'),$('tl'),$('tw')])el.classList.toggle('tracing',!!d);
  document.querySelector('.trbar').classList.toggle('on',!!d);
  if(!d){for(const e of document.querySelectorAll('#dia .cl.tL'))e.classList.remove('tL');$('trace').innerHTML='Point at any instruction, or at a line of the program, to trace its data. Click to keep it; press Esc to clear.';return}
  const cons=S.all.filter(x=>x.st!=='X'&&x.deps?.includes(d.id)).map(x=>x.id);
  const tag=(ids,cls)=>{for(const i of ids)for(const e of document.querySelectorAll(`[data-id="${i}"]`))e.classList.add(cls)};
  tag([d.id],'tA');tag(d.deps||[],'tP');tag(cons,'tC');
  if(d.elim&&d.pd!=null)for(const e of document.querySelectorAll(`#dia [data-p="${d.pd}"]`)){e.classList.add('tA');e.style.setProperty('--h',hue(d.id))}
  for(const e of document.querySelectorAll('#dia .cl.tL'))e.classList.remove('tL');
  let line=document.querySelector(`#dia .cl[data-pc="${d.ins.pc}"]`);
  if(!line&&hovPc!==d.ins.pc){hovPc=d.ins.pc;redrawDia();trace();return}
  if(line){line.classList.add('tL');line.style.setProperty('--h',hue(d.id))}
  // say it in words, naming each instruction with its text and colour
  const nm=(x,k)=>`<span class="sx ${k}" style="--h:${hue(x.id)}">#${x.id} ${esc(x.ins.text)}</span>`;
  const srcs=[];for(const s of d.src||[])if(s.r&&!srcs.some(t=>t.r===s.r))srcs.push({...s,n:(d.src||[]).filter(t=>t.r===s.r).length});
  const rd=srcs.map(s=>{const p=s.from&&S.all[s.from-1];const two=s.n>1?' (both inputs)':'';
    return p?`${RN(s.r)}${two} from ${nm(p,'sp')}${p.st==='IQ'||p.st==='EX'?' <span class="dim">not ready yet</span>':''}`:`${RN(s.r)}${two}, already committed`});
  const head=`<b>#${d.id} ${esc(d.ins.text)}</b>`;
  const a=d.zero?`always gives 0, so it reads nothing: ${RN(d.ins.rd)} now points at <b>p0</b>, which always holds <b>0</b> (a zero idiom)`:d.elim?`a copy: ${RN(d.ins.rd)} now points at <b>${PN(d.pd)}</b>, the register ${RN(d.esrc)} uses`+(srcs.length?`, which gets its value ${rd[0].replace(/^[xf]\d+ /,'')}`:''):!d.src?'not renamed yet, so its inputs aren’t known':srcs.length?`gets ${rd.join(' and ')}`:'reads no registers';
  const b=cons.length?`its result is used by ${cons.map(i=>nm(S.all[i-1],'sc')).join(' ')}`:hasDest(d.ins)?'nothing uses its result yet':'';
  $('trace').innerHTML=[head,a,b].filter(Boolean).join(' · ');
}

/* ---------- where the time went ---------- */
const SEG=[['front end (fetch, decode, rename)','s0'],['waiting for inputs','s1'],['waiting for a unit or its turn','s2'],['executing','s3'],['finished, waiting to commit','s4']];
function segs(d,c){
  if(d.fC==null)return null;
  const end=d.cAt??c;
  return [(d.rC??c)-d.fC+1,d.wI||0,d.wU||0,d.issueAt!=null?(d.wbAt??c+1)-d.issueAt:0,d.wbAt!=null?end-d.wbAt+1:0];
}
function timeChart(){
  const c=S.cycle,rows=S.all.filter(d=>d.st!=='X').slice(-60),data=rows.map(d=>[d,segs(d,c)]),mx=Math.max(1,...data.map(([,s])=>s.reduce((a,b)=>a+b,0)));
  const done=S.all.filter(d=>d.st==='C'||d.st==='EXC'),tot=[0,0,0,0,0];for(const d of done)segs(d,c).forEach((v,i)=>tot[i]+=v);
  const sum=tot.reduce((a,b)=>a+b,0);
  const key=`<div class="twk">${SEG.map(([n,cl])=>`<span><i class="${cl}"></i>${n}</span>`).join('')}</div>`;
  const all=sum?`<div class="twt"><p>Across the ${done.length} finished instructions, ${SEG.map(([n],i)=>[n,tot[i]]).sort((a,b)=>b[1]-a[1]).slice(0,2).map(([n,v])=>`<b>${Math.round(v/sum*100)}%</b> of the time went to ${n}`).join(' and ')}.</p><div class="twb">${tot.map((v,i)=>v?`<i class="${SEG[i][1]}" style="width:${v/sum*100}%" title="${SEG[i][0]}: ${Math.round(v/sum*100)}%"></i>`:'').join('')}</div></div>`:'<p class="empty">Step the clock to fill this in.</p>';
  $('tw').innerHTML=key+all+data.map(([d,s])=>{const t=s.reduce((a,b)=>a+b,0);return `<div class="twr${sel===d.id?' on':''}" data-id="${d.id}"><span class="twl" style="--h:${hue(d.id)}">#${d.id} ${esc(d.ins.op)}</span><div class="twb" style="width:${t/mx*100}%">${s.map((v,i)=>v?`<i class="${SEG[i][1]}" style="width:${v/t*100}%" title="${SEG[i][0]}: ${v} cycle${v>1?'s':''}"></i>`:'').join('')}</div><span class="twn">${t}${/^(C|EXC)$/.test(d.st)?'':'…'}</span></div>`}).join('')+(S.st.squash?`<p class="empty" style="margin-top:8px">${S.st.squash} thrown-away instruction${S.st.squash>1?'s are':' is'} left out.</p>`:'');
}

const nameIds=t=>esc(t).replace(/#(\d+)(?: ([a-z]+)\b)?/g,(m,id,op,at,str)=>{const d=S.all[id-1];if(!d)return m;const same=op&&op===d.ins.op;return `<span class="sx" data-id="${d.id}" style="--h:${hue(d.id)}">#${d.id} ${esc(d.ins.text)}</span>`+(op&&!same?' '+op:/^ [xf]\d+ =/.test(str.slice(at+m.length))?':':'')});
const STAGES=[['fetch','Fetch'],['dec','Decode'],['ren','Rename & dispatch'],['iss','Issue'],['ex','Execute'],['mem','Memory'],['wb','Write back'],['com','Commit']];
function stages(){
  const sn=S.sn||{};
  $('stages').innerHTML=STAGES.map(([k,n],i)=>`<li class="${sn[k]&&!/^(Empty|Nothing|All units are idle|No memory|The stations are empty)/.test(sn[k])?'act':''}"><b>${i+1}</b><span>${esc(n)}</span><p>${S.cycle?(sn[k]?nameIds(sn[k]):'—'):i?'—':'Press Step to start the clock.'}</p></li>`).join('');
}

function prfView(){
  const c=S.cycle,free=new Set(S.free),rows=[];
  const fr2=new Set(S.ffree);for(let p=0;p<S.pw.length;p++){const d=S.pw[p];if(d&&!free.has(p)&&!fr2.has(p))rows.push([p,d,0])}
  for(const d of S.cm)if(d.old!=null&&d.freed&&d.oldW)rows.push([d.old,d.oldW,d]);
  if(S.map.some((p,q)=>q&&p===0)||S.cmap.some((p,q)=>q&&p===0))rows.push([0,null,0]);
  const isStart=p=>p&&!S.pw[p]&&S.init0.includes(p);
  for(const e of S.rob)if(e.old!=null&&e.old!==e.pd&&!e.oldW&&isStart(e.old)&&!free.has(e.old)&&!rows.some(x=>x[0]===e.old))rows.push([e.old,'start',0]);
  for(const d of S.cm)if(d.old!=null&&d.freed&&!d.oldW&&d.old&&S.init0.includes(d.old))rows.push([d.old,'start',d]);
  rows.sort((a,b)=>a[0]-b[0]);
  if(!rows.length){$('prfv').innerHTML='<p class="empty">No instruction has a physical register yet. Press Step.</p>';return}
  $('prfv').innerHTML=`<p class="mvh">Each instruction that makes a result gets its own physical register at rename. It holds that value until a later write to the same register commits. Before the program runs, every register name already needs a value (a program may read x5 before writing it), so x0–x15 start in p0–p15 holding their starting values, and only the other registers are free. <b>Count</b> is how many committed register names point at it; a copy makes two names share one register, and the register is freed only when the count reaches 0.${P.fp?' x registers use p0, p1, …; f registers use their own file, fp0, fp1, ….':''}</p><table class="mv pr"><thead><tr><th>Register</th><th>Written by</th><th>Value</th><th title="How many committed register names point at it. It is freed when this reaches 0.">Count</th><th>Status</th></tr></thead><tbody>`+rows.map(([p,d,fr])=>{
    const cn=[...Array(NA).keys()].filter(q=>S.cmap[q]===p).map(RN),cnt=S.rc[p]?`<b>${S.rc[p]}</b>${cn.length?` <span class="dim">${cn.join(', ')}</span>`:''}`:'<span class="dim">0, not committed yet</span>';
    if(d==='start'){const q=S.init0.indexOf(p),n=RN(q),rp=S.rob.find(e=>e.old===p&&e.pd!=null);return `<tr class="${fr?'mf':''}"><td>${PN(p)}</td><td><span class="dim">${n}’s starting value</span></td><td><b>${fv(S.prf[p],isF(q))}</b> <span class="dim">from the start</span></td><td>${fr?'<b>0</b> <span class="dim">freed</span>':cnt}</td><td>${fr?`<span class="dim">freed: #${fr.id} committed a newer ${n}</span>`:rp?`older ${n}: freed when #${rp.id} commits`:'—'}</td></tr>`}
    if(!d)return `<tr><td>p0</td><td><span class="dim">x0: always 0</span></td><td><b>0</b></td><td>${cnt}</td><td>${[...Array(NA).keys()].filter(q=>q&&S.map[q]===0).map(RN).map(n=>n+' set to 0 here').join(', ')||'—'}</td></tr>`;
    const nmP=[...Array(NA).keys()].filter(q=>S.map[q]===p).map(RN),x=RN(d.ins.rd),rp=S.rob.find(e=>e.old===p&&e.pd!=null);
    const val=fr||d.st==='WB'||d.st==='C'?`<b>${fv(S.prf[p],isF(d.ins.rd))}</b> <span class="dim">since cycle ${d.wbAt}</span>`:d.st==='EX'?`<span class="hot">on its way: arrives in cycle ${d.doneAt}</span>`:`<span class="dim">not yet: #${d.id} hasn’t run</span>`;
    const role=fr?`<span class="dim">freed: #${fr.id} committed a newer ${x}</span>`:nmP.length>1?`shared by ${nmP.join(' and ')} (a copy)`:S.map[d.ins.rd]===p?`newest ${x}${S.cmap[d.ins.rd]===p?', committed':''}`:rp?`older ${x}: freed when #${rp.id} commits`:`older ${x}`;
    const now=d.ev[c]==='W'?'mw':fr?'mf':d.ev[c]==='R'?'mr':'';
    return `<tr class="${now}"><td>${PN(p)}</td><td><span class="who" style="--h:${hue(d.id)}">#${d.id}</span> ${esc(d.ins.text)}</td><td>${val}</td><td>${fr?'<b>0</b> <span class="dim">freed</span>':cnt}</td><td>${role}</td></tr>`}).join('')+'</tbody></table>';
}

function memView(){
  const c=S.cycle,ad=new Set([...Object.keys(S.P.mem),...Object.keys(S.mem),...Object.keys(S.touch)].map(Number));
  for(const d of S.all)if(d.addr!=null&&!badAddr(d.addr)&&d.st!=='X')ad.add(d.addr);
  const pend={};for(const d of S.rob)if(d.ins.t==='S'&&d.addr!=null&&!d.exc)pend[d.addr]=d;
  const L=[...ad].sort((a,b)=>a-b);
  if(!L.length){$('memv').innerHTML='<p class="empty">This program doesn’t use memory. Try one of the Memory examples.</p>';return}
  $('memv').innerHTML=`<p class="mvh">Every word this program uses. A store only changes memory when it commits; until then its value waits in the reorder buffer.</p><table class="mv"><thead><tr><th>Address</th><th>Value</th><th>Last change</th></tr></thead><tbody>`+L.map(a=>{
    const t=S.touch[a],p=pend[a],now=t&&t.c===c,start=+S.P.mem[a]||0;
    const op=t&&S.all[t.id-1]?.ins.op,what=p?`<span class="hot">#${p.id} ${p.ins.op} will write ${fv(p.sval)} when it commits</span>`:t?.k==='w'?`#${t.id} ${op} wrote ${fv(t.val)} in cycle ${t.c}`:t?`#${t.id} ${op} read it in cycle ${t.c}`:a in S.P.mem?`set by .data`:'never written';
    return `<tr class="${now?(t.k==='w'?'mw':'mr'):''}"><td>${hex(a)}</td><td><b>${fv(S.mem[a])}</b>${(+S.mem[a]||0)!==start?` <s>${fv(start)}</s>`:''}</td><td>${what}</td></tr>`}).join('')+'</tbody></table>';
}

function render(){
  const c=S.cycle,st=S.st;
  $('cyc').textContent=c;$('tot').textContent=total+(capped?'+':'');
  $('scrub').max=total;$('scrub').value=c;
  $('back').disabled=c===0;$('step').disabled=S.done||c>=MAXC;
  const sd=sel&&S.all[sel-1];if(!sd)sel=null;memView();prfView();
  $('figs').innerHTML=[[`${S.cfg.w}-wide`,S.cfg.w>1?`superscalar: up to ${S.cfg.w} instructions per stage each cycle`:'scalar: one instruction per stage each cycle'],[st.commit,'committed'],[c?(st.commit/c).toFixed(2):'0.00','instructions per cycle'],[`${st.mis} of ${st.br}`,'branches guessed wrong'],...(S.cfg.btb?[[`${st.btbHit} of ${st.btbLook}`,'found in the branch target buffer']]:[]),...(st.ret?[[`${st.retMis} of ${st.ret}`,'returns guessed wrong']]:[]),[`${st.miss} of ${st.miss+st.hit}`,'cache misses'],[st.squash,'thrown away'],...(S.cfg.spec||st.replay?[[st.replay,'loads replayed']]:[]),...(st.elim?[[st.elim,'copies eliminated']]:[]),...(st.zero?[[st.zero,'zero idioms']]:[]),...(st.exc?[[st.exc,'exceptions']]:[])].map(([v,l])=>`<div><b>${v}</b><span>${l}</span></div>`).join('');
  const m=anim&&!matchMedia('(prefers-reduced-motion: reduce)').matches?snapPos():null;anim=false;
  const r=vert?diagramV():diagramH();
  $('dia').setAttribute('viewBox',`0 0 ${r.w} ${r.h}`);$('dia').classList.toggle('v',vert);$('dia').innerHTML=r.o;
  if(m)flip(m,timer&&spd==='fast'?340:380);
  stages();
  if(sd){
    const I=sd.ins,head=S.rob[0],by=sd.by?(sd.by.why==='exception'?`when #${sd.by.id} raised an exception`:sd.by.why==='memory order'?`when store #${sd.by.id} found that a younger load had read its address too early (a load replay)`:sd.by.why==='jump'?`when decode found that #${sd.by.id} is a jump that fetch did not know about (it was not in the branch target buffer)`:`after branch #${sd.by.id} was mispredicted`):'';
    const msg={F:sd.wait||'Just fetched. It moves to decode next cycle.',D:sd.wait||'Decoded. Next it is renamed and gets a reorder buffer slot.',IQ:sd.wait||'Every input is ready. It issues as soon as a unit is free.',EX:`Running in ${sd.fu}${sd.note?`: ${sd.note}`:''}. The result is ready in cycle ${sd.doneAt}.`,WB:sd.exc?`Finished with a problem (${sd.exc}). The exception is taken only when it reaches the head of the reorder buffer, in case an older branch turns out to be mispredicted.`:head===sd?'Finished, and the oldest instruction in flight. It commits next cycle.':`Finished (${vtxt(sd)}), but it can't commit until older #${head?.id} does. Results become permanent in program order.`,C:`Committed in cycle ${sd.cAt}${vtxt(sd)?`: ${vtxt(sd)}`:''}.`,X:`Thrown away ${by}.`,EXC:`Raised an exception in cycle ${sd.cAt} (${sd.exc}). It and everything after it were thrown away.`}[sd.st];
    const rows=[['Address',hex(I.pc*4)]];
    if(sd.src)sd.src.forEach(s=>rows.push([`Input ${RN(s.r)}`,s.r?`${PN(s.p)}${s.tag&&sd.st==='IQ'?`, from #${s.tag.id}${s.tag.readyAt!=null?`, ready in cycle ${s.tag.readyAt}`:''}`:` = ${fv(val(s),isF(s.r))}`}`:'0']));
    if(sd.pd!=null)rows.push(['Result',sd.zero?`${RN(I.rd)} points at p0, which always holds 0: done at rename, without waiting for any input (a zero idiom)`:sd.elim?`${RN(I.rd)} shares ${PN(sd.pd)} with ${RN(sd.esrc)}: a copy, done at rename with no new register (move elimination)`:`${RN(I.rd)} into ${PN(sd.pd)}; frees ${PN(sd.old)} when it commits`]);
    if(I.t==='B')rows.push(['Prediction',`${sd.predT?'taken':'not taken'}${sd.taken!=null?`, actually ${sd.taken?'taken':'not taken'}`:''}`]);
    if(I.t==='C')rows.push(['Return address',`${hex((I.pc+1)*4)}, written to x1${S.cfg.ras?' and pushed onto the return address stack':''}`]);
    if(I.t==='RT')rows.push(['Guessed target',sd.rasSrc==='ras'?`${hex(sd.predNext*4)}, from the return address stack`:sd.rasSrc==='btb'?`${hex(sd.predNext*4)}, where it went last time`:'none']),sd.next!=null&&rows.push(['Actual target',hex(sd.next*4)]);
    if(sd.addr!=null)rows.push(['Memory address',hex(sd.addr)]);
    if(sd.from)rows.push(['Data came from',sd.from]);
    $('why').innerHTML=`<h3>Selected instruction</h3><span class="who" style="--h:${hue(sd.id)}">#${sd.id} ${esc(I.text)}</span><div>${esc(msg)}</div><dl>${rows.map(([a,b])=>`<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>`;
  }else $('why').innerHTML=`<h3>Selected instruction</h3><p class="empty">Click any instruction in the diagram or the timeline to see where it is and what it is waiting for.</p>`;
  const rows=S.all.slice(-150),lo=Math.max(1,c-79),cols=[];for(let k=lo;k<=c;k++)cols.push(k);
  $('tl').innerHTML=`<thead><tr><th></th>${cols.map(k=>`<th>${k}</th>`).join('')}</tr></thead><tbody>${rows.map(d=>`<tr class="${d.st==='X'?'sq':''}${sel===d.id?' on':''}" data-id="${d.id}"><th title="${esc(d.ins.text)}" style="--h:${hue(d.id)}">#${d.id} ${esc(d.ins.text)}</th>${cols.map(k=>{const L=d.ev[k]||'';return `<td class="${L==='!'?'Q':L}${k===c?' now':''}">${L==='X'?'✕':L}</td>`}).join('')}</tr>`).join('')}</tbody>`;
  const w=$('tlw');w.scrollLeft=w.scrollWidth;
  if(sel){const r=w.querySelector(`tr[data-id="${sel}"]`);if(r&&(r.offsetTop<w.scrollTop+26||r.offsetTop>w.scrollTop+w.clientHeight-30))w.scrollTop=r.offsetTop-60}else w.scrollTop=w.scrollHeight;
  timeChart();trace();
}

function fwd(){if(S.done||S.cycle>=MAXC){stop();return}step(S);anim=true;render()}
let spd='normal';
const SPD={normal:1,fast:2};
const HELP='Step moves one clock cycle. Play steps on its own: fast is 2 cycles a second, normal 1, and slow walks through each stage of a cycle with a short explanation. Drag the slider to jump to any cycle.';
let gq=null,gi=0;
function gclear(){for(const t of document.querySelectorAll('#dia text.gd,#stages li.gd'))t.classList.remove('gd');$('pbh').classList.remove('gdx')}
function stop(){clearInterval(timer);clearTimeout(timer);timer=null;gq=null;gclear();$('play').textContent='▶ Play';$('play').classList.remove('on');$('pbh').textContent=HELP}
const IDLE=/^(Empty|Nothing|All units are idle|No memory|The stations are empty)/;
function gshow(){
  // slow play: show one stage of this cycle at a time, then move to the next cycle
  if(!timer)return;
  if(!gq||gi>=gq.length){
    if(S.done||S.cycle>=MAXC){stop();return}
    fwd();const sn=S.sn||{};
    gq=STAGES.map(([k,n],i)=>[i,n,sn[k]]).filter(x=>x[2]&&!IDLE.test(x[2]));gi=0;
    if(!gq.length)gq=[[-1,'','Nothing moves this cycle.']];
  }
  const [i,n,t]=gq[gi++];gclear();
  if(i>=0){for(const el of document.querySelectorAll('#dia text'))if(el.querySelector('.num')?.textContent===String(i+1))el.classList.add('gd');$('stages').children[i]?.classList.add('gd')}
  $('pbh').classList.add('gdx');
  $('pbh').innerHTML=`<b>Cycle ${S.cycle}${i>=0?` · ${i+1} ${esc(n)}`:''}</b> ${nameIds(t)}${S.done&&gi>=gq.length?' <b>The program has finished.</b>':''}`;
  timer=setTimeout(gshow,Math.min(7000,2200+t.length*28));
}
function play(){if(timer){stop();return}if(S.done)goto(0);$('play').textContent='⏸ Pause';$('play').classList.add('on');
  if(spd==='slow'){timer=1;gq=null;gshow();return}
  $('pbh').textContent=`Playing at ${spd} speed, ${SPD[spd]} cycle${SPD[spd]>1?'s':''} a second. Press Pause or Step to stop.`;timer=setInterval(()=>{fwd();if(S.done)stop()},1000/SPD[spd])}

$('ex').innerHTML=[...new Set(EXAMPLES.map(e=>e.g))].map(g=>`<optgroup label="${esc(g)}">${EXAMPLES.map((e,i)=>e.g===g?`<option value="${i}">${esc(e.name)}</option>`:'').join('')}</optgroup>`).join('');
const tip=()=>{const x=EXAMPLES[exIdx];$('tip').innerHTML=x&&$('src').value===x.src?`<b>What to watch</b> ${esc(x.tip)}`:'<b>Your program</b> Step through it and watch the lit paths.'};
$('step').onclick=()=>{stop();fwd()};
$('back').onclick=()=>{stop();goto(Math.max(0,S.cycle-1))};
$('reset').onclick=()=>{stop();goto(0)};
$('end').onclick=()=>{stop();goto(total)};
$('play').onclick=play;
for(const b of document.querySelectorAll('.sb'))b.onclick=()=>{spd=b.dataset.s;for(const x of document.querySelectorAll('.sb'))x.setAttribute('aria-pressed',x===b);if(timer){stop();play()}else $('pbh').textContent=spd==='slow'?'Slow: press Play to walk through each cycle one stage at a time, with a short explanation of each.':`Speed set to ${spd}: press Play to step automatically at ${SPD[spd]} cycle${SPD[spd]>1?'s':''} a second.`};
$('scrub').oninput=e=>{stop();goto(+e.target.value)};
$('ex').onchange=e=>{stop();exIdx=+e.target.value;const x=EXAMPLES[exIdx];for(const[k,v]of Object.entries({...DEF,...x.cfg}))$(k).value=String(v);$('src').value=x.src;sel=null;rebuild(x.cyc);tip()};
let deb;$('src').oninput=()=>{stop();clearTimeout(deb);deb=setTimeout(()=>{sel=null;rebuild(0);tip()},350)};
for(const k of[...CFG,'bp'])$(k).onchange=()=>{stop();rebuild(S?S.cycle:0)};
/* a program line stands for its instruction: the one in flight if there is one, otherwise the latest that ran */
const idAtPc=pc=>{const r=S.all.filter(d=>d.ins.pc===pc&&d.st!=='X');const f=r.find(d=>d.st!=='C');return (f||r[r.length-1])?.id??null};
const pick=e=>{const t=e.target.closest('[data-id]');if(t)return +t.dataset.id;const l=e.target.closest('#dia [data-pc]');return l?idAtPc(+l.dataset.pc):null};
document.addEventListener('click',e=>{const id=pick(e);if(id==null)return;sel=sel===id?null:id;render()});
for(const id of['dia','tl','tw','stages']){const el=$(id);
  el.addEventListener('pointerover',e=>{const n=pick(e);if(escHold!==undefined){if(n===escHold)return;escHold=undefined}if(n!==hov){hov=n;trace()}});
  el.addEventListener('pointerleave',()=>{hov=null;escHold=undefined;if(hovPc!=null){hovPc=null;redrawDia()}trace()})}
document.addEventListener('keydown',e=>{if(/TEXTAREA|SELECT|INPUT/.test(e.target.tagName))return;
  if(e.key==='Escape'){if(sel!=null||hov!=null||hovPc!=null){e.preventDefault();escHold=hov;sel=null;hov=null;hovPc=null;render()}return}
  if(e.key==='ArrowRight'){e.preventDefault();stop();fwd()}else if(e.key==='ArrowLeft'){e.preventDefault();stop();goto(Math.max(0,S.cycle-1))}else if(e.key===' '&&e.target.tagName!=='BUTTON'){e.preventDefault();play()}});
const ro=new ResizeObserver(()=>{const v=$('dg').clientWidth<880;if(v!==vert){vert=v;if(S)render()}});ro.observe($('dg'));

function start(d){
  d=d||{};exIdx=Number.isInteger(d.ex)&&EXAMPLES[d.ex]?d.ex:0;
  vert=$('dg').clientWidth<880;
  if(d.cfg){const has=(k,v)=>[...$(k).options].some(o=>o.value===String(v));for(const k of[...CFG,'bp'])if(d.cfg[k]!=null&&has(k,d.cfg[k]))$(k).value=String(d.cfg[k])}
  $('ex').value=String(exIdx);$('src').value=typeof d.src==='string'?d.src:EXAMPLES[exIdx].src;sel=d.sel??null;
  rebuild(Number.isInteger(d.cyc)?d.cyc:EXAMPLES[exIdx].cyc);tip();
  window.claude?.hot?.snapshot?.(()=>({src:$('src').value,cfg,ex:exIdx,cyc:S?S.cycle:0,sel}));
}
window.claude?.hot?.ready?window.claude.hot.ready(start):start(window.claude?.hot?.data??{});
}
</script>
</body>
</html>
