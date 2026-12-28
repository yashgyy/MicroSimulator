/* ---------- assembler ---------- */
function parse(src){
  const labels={},mem={},errs=[],pend=[],prog=[],labAt={};
  const num=s=>{const v=Number(String(s).trim());if(!Number.isInteger(v))throw `"${s}" is not a number`;return v|0};
  const reg=s=>{s=s.trim().toLowerCase();if(s==='zero')return 0;const m=/^x(\d{1,2})$/.exec(s);return m&&+m[1]<REGS?+m[1]:-1};
  src.split('\n').forEach((raw,ln)=>{
    let s=raw.replace(/#.*$/,'').trim(),m;
    while((m=/^([A-Za-z_]\w*):\s*/.exec(s))){labels[m[1]]=pend.length;(labAt[pend.length]??=[]).push(m[1]);s=s.slice(m[0].length)}
    if(!s)return;
    if(/^\.data\b/i.test(s)){try{const p=s.split(/[\s,]+/).slice(1);const a=num(p[0]);if(a%4)throw 'the address must be a multiple of 4';p.slice(1).forEach((v,i)=>mem[a+4*i]=num(v))}catch(e){errs.push(`Line ${ln+1}: ${e}`)}return}
    const sp=s.search(/\s/),op=(sp<0?s:s.slice(0,sp)).toLowerCase(),args=sp<0?[]:s.slice(sp).split(',').map(x=>x.trim()).filter(Boolean);
    pend.push({op,args,ln});
  });
  for(const p of pend){
    const D=OPS[p.op];
    if(!D){errs.push(`Line ${p.ln+1}: unknown instruction "${p.op}"`);prog.push(null);continue}
    const a=p.args,I={op:p.op,t:D[0],ln:p.ln,pc:prog.length,rd:0,rs1:0,rs2:0,imm:0,target:0,labels:labAt[prog.length]||[]};
    const need={R:3,I:3,LI:2,L:2,S:2,B:3,J:1}[I.t];
    try{
      if(a.length!==need)throw `${p.op} takes ${need} operand${need>1?'s':''}`;
      const R=(i,f)=>{const r=reg(a[i]);if(r<0)throw `"${a[i]}" is not a register (x0 to x15)`;I[f]=r};
      const lab=s=>{if(!Object.hasOwn(labels,s))throw `there is no label "${s}"`;return labels[s]};
      switch(I.t){
        case'R':R(0,'rd');R(1,'rs1');R(2,'rs2');break;
        case'I':R(0,'rd');R(1,'rs1');I.imm=num(a[2]);break;
        case'LI':R(0,'rd');I.imm=num(a[1]);break;
        case'L':case'S':{R(0,I.t==='L'?'rd':'rs2');const m=/^(.*)\((.+)\)$/.exec(a[1]);if(!m)throw 'write the address as offset(register), like 4(x1)';I.imm=m[1].trim()?num(m[1]):0;const r=reg(m[2]);if(r<0)throw `"${m[2]}" is not a register`;I.rs1=r;break}
        case'B':R(0,'rs1');R(1,'rs2');I.target=lab(a[2]);break;
        case'J':I.target=lab(a[0]);break;
      }
    }catch(e){errs.push(`Line ${p.ln+1}: ${e}`)}
    I.text=p.op+(a.length?' '+a.join(', '):'');prog.push(I);
  }
  return {prog,mem,errs,labels,endLabels:labAt[prog.length]||[]};
}

/* ---------- the core ----------
   Renaming uses a physical register file: a map from each architectural register
   to a physical one, a committed map, and a free list. Each instruction that writes
   a register takes a free physical register at rename and frees the previous one
   when it commits. Exceptions are recorded when they happen and taken at commit. */
function init(P,cfg){
  const N=cfg.prf;
  return {P,cfg,cycle:0,pc:0,
    map:[...Array(REGS).keys()],cmap:[...Array(REGS).keys()],free:Array.from({length:N-REGS},(_,i)=>REGS+i),prf:Array(N).fill(0),pw:Array(N).fill(null),
    rob:[],iq:[],fl:[],dl:[],fdrop:[],units:UNITS.map(([name,cls])=>({name,cls,ops:[],last:-1,busy:0})),
    mem:{...P.mem},cache:[0,1,2,3].map(()=>[{v:0},{v:0}]),lru:0,pred:Array(16).fill(1),all:[],
    act:new Set(),cm:[],redir:null,sn:{},memEv:[],excNow:null,predPc:null,updPc:null,
    btb:Array(cfg.btb||0).fill(null),btbHot:[],btbNew:[],
    st:{commit:0,br:0,mis:0,hit:0,miss:0,fwd:0,squash:0,exc:0,btbLook:0,btbHit:0,late:0},done:!P.prog.length};
}
const mark=(d,c,L)=>{d.ev[c]=L};
const ready=(s,c)=>!s.tag||(s.tag.readyAt!=null&&c>=s.tag.readyAt);
const val=s=>s.tag?s.tag.val:s.val;
const victim=set=>set.find(x=>!x.v)||set.reduce((a,b)=>a.u<b.u?a:b);
const badAddr=a=>a<0||a>=MEMTOP||a%4!==0;
const archVal=(S,r)=>S.prf[S.cmap[r]];

function look(S,addr,c){
  const ln=addr>>4,set=S.cache[ln&3],t=ln>>2;S.lru++;
  let w=set.find(x=>x.v&&x.t===t);
  if(w){w.u=S.lru;const left=w.f-(c+1);
    if(left>HIT){S.st.miss++;return{lat:left,note:`L1 miss, but line ${hex(ln<<4)} is already on its way`}}
    S.st.hit++;return{lat:HIT,note:'L1 hit'}}
  S.st.miss++;w=victim(set);Object.assign(w,{v:1,t,ln,u:S.lru,f:c+1+S.cfg.miss});
  return{lat:S.cfg.miss,note:`L1 miss: line ${hex(ln<<4)} comes from main memory`};
}
function storeLine(S,addr,c){
  const ln=addr>>4,set=S.cache[ln&3],t=ln>>2;S.lru++;
  let w=set.find(x=>x.v&&x.t===t);
  if(!w){w=victim(set);Object.assign(w,{v:1,t,ln,f:c})}
  w.u=S.lru;
}

// throw away every instruction that matches, give back its physical register, and rebuild the map
function squash(S,young,c,by){
  let k=0;
  const kill=d=>{if(d.st==='X')return;d.st='X';d.by=by;mark(d,c,'X');if(d.pd!=null){S.free.push(d.pd);S.pw[d.pd]=null}k++};
  for(const q of['rob','iq','fl','dl']){S[q].filter(young).forEach(kill);S[q]=S[q].filter(d=>!young(d))}
  for(const u of S.units){u.ops.filter(young).forEach(d=>{kill(d);if(d.ins.op==='div')u.busy=c});u.ops=u.ops.filter(d=>!young(d))}
  S.map=[...S.cmap];for(const d of S.rob)if(d.pd!=null)S.map[d.ins.rd]=d.pd;
  S.free.sort((a,b)=>a-b);S.st.squash+=k;
  return k;
}

/* beq / bne only ask "are these two values equal?", which is quick to check. With the
   setting on, decode checks them straight away when both values are already known. */
function earlyBr(S,c,cfg){
  const out=[];
  for(let i=0;i<S.dl.length;i++){
    const d=S.dl[i],I=d.ins;
    if(I.t==='J'&&d.btbMiss){
      d.predNext=I.target;S.st.late++;btbPut(S,I);S.act.add('jdec');
      const n=squash(S,e=>e.id>d.id,c,{id:d.id,why:'jump'});S.redir={by:d.id,to:I.target,k:n,jdec:1,seq:S.pc};S.pc=I.target;
      out.push(` #${d.id} j: decode sees that it is a jump. Fetch did not know, because it was not in the branch target buffer, so it carried straight on; ${n?`the ${n} instruction${n>1?'s':''} fetched after it ${n>1?'are':'is'} thrown away, `:''}fetch is redirected to ${hex(I.target*4)}, and the jump is added to the branch target buffer.`);
      break;
    }
    if(!cfg.eb||(I.op!=='beq'&&I.op!=='bne'))continue;
    const known=r=>{if(!r)return true;if(S.dl.slice(0,i).some(e=>hasDest(e.ins)&&e.ins.rd===r))return false;const pr=S.pw[S.map[r]];return !pr||pr.st==='WB'||pr.st==='C'};
    if(!known(I.rs1)||!known(I.rs2)){out.push(` #${d.id} ${I.op} can't be checked here: x${known(I.rs1)?I.rs2:I.rs1} is still being computed, so it goes on to execute like any other branch.`);continue}
    const v1=I.rs1?S.prf[S.map[I.rs1]]:0,v2=I.rs2?S.prf[S.map[I.rs2]]:0;
    d.early=1;d.taken=OPS[I.op][2](v1,v2);d.next=d.taken?I.target:I.pc+1;d.note='resolved in decode';
    S.updPc=I.pc;S.st.br++;S.st.early=(S.st.early||0)+1;const k=I.pc&15;S.pred[k]=Math.max(0,Math.min(3,S.pred[k]+(d.taken?1:-1)));if(d.taken)btbPut(S,I);
    S.act.add('ebr');
    let t=` #${d.id} ${I.op}: x${I.rs1} = ${v1} and x${I.rs2} = ${v2} are already known, so decode checks the branch now: ${d.taken?'taken':'not taken'}`;
    if(d.next!==d.predNext){S.st.mis++;d.mis=1;S.act.add('mis');const n=squash(S,e=>e.id>d.id,c,{id:d.id,why:'branch'});S.redir={by:d.id,to:d.next,k:n,early:1,seq:S.pc};S.pc=d.next;out.push(t+`, so the guess was wrong. Fetch is redirected right away, instead of waiting for execute.`);break}
    out.push(t+', the guess was right.');
  }
  return out.join('');
}

/* branch target buffer: tells fetch which addresses hold a branch or jump, and where it goes.
   Size 0 means perfect: fetch always knows. */
const lbWhy=I=>I.t==='J'?'jump':'taken';
function btbHas(S,pc){const n=S.cfg.btb;if(!n)return true;const e=S.btb[pc%n];return !!e&&e.pc===pc}
function btbPut(S,I){const n=S.cfg.btb;if(!n||btbHas(S,I.pc))return;const k=I.pc%n;S.btb[k]={pc:I.pc,op:I.op,target:I.target,old:S.btb[k]};S.btbNew.push(k)}

function exec(S,d,u,c){
  const I=d.ins,D=OPS[I.op],[a,b]=d.src.map(val);let lat=LAT[D[1]]||1;d.note='';
  switch(I.t){
    case'R':if(I.op==='div'&&b===0){d.exc='divide by zero';d.val=0;d.note='divide by zero!'}else d.val=D[2](a,b);break;
    case'I':d.val=D[2](a,I.imm);break;
    case'LI':d.val=I.imm;break;
    case'B':d.taken=D[2](a,b);d.next=d.taken?I.target:I.pc+1;break;
    case'J':d.taken=true;d.next=I.target;break;
    case'S':d.addr=a+I.imm;d.sval=b;lat=1;if(badAddr(d.addr)){d.exc=`bad address ${hex(d.addr)}`;d.note=d.exc}else d.note=`address ${hex(d.addr)}`;break;
    case'L':{d.addr=a+I.imm;
      if(badAddr(d.addr)){d.exc=`bad address ${hex(d.addr)}`;d.val=0;lat=1;d.note=d.exc;break}
      const st=[...S.rob].reverse().find(e=>e.id<d.id&&e.ins.t==='S'&&e.addr===d.addr&&!e.exc);
      if(st){d.val=st.sval;lat=2;S.st.fwd++;d.note=`value forwarded from store #${st.id}`;S.memEv.push(`#${d.id} lw ${hex(d.addr)}: took the value from store #${st.id}, no cache access needed`)}
      else{const r=look(S,d.addr,c);d.val=S.mem[d.addr]|0;lat=1+r.lat;d.note=r.note;S.act.add('mem');S.memEv.push(`#${d.id} lw ${hex(d.addr)}: ${r.note} (${r.lat} cycles)`)}}
  }
  u.last=c;if(I.op==='div')u.busy=c+lat;
  Object.assign(d,{issueAt:c,lat,readyAt:c+lat,doneAt:c+lat+1,fu:u.name,st:'EX',wait:''});
  u.ops.push(d);S.iq.splice(S.iq.indexOf(d),1);mark(d,c,'I');S.act.add('iss:'+grp(I));
}

function issue(S,c){
  let block=null;const out=[];
  for(const d of S.iq.slice()){
    if(block){d.wait=`In-order issue: stuck behind #${block.id}, which isn't ready yet.`;d.wU=(d.wU||0)+1;continue}
    const I=d.ins,D=OPS[I.op];let w=null,u=null,inp=false;
    for(const s of d.src)if(!ready(s,c)){w=`Waiting for x${s.r} (p${s.p}) from #${s.tag.id} ${s.tag.ins.op}${s.tag.readyAt!=null?`, which delivers it in cycle ${s.tag.readyAt}`:", which hasn't started yet"}.`;inp=true;break}
    if(!w&&I.t==='L'){const st=S.rob.find(e=>e.id<d.id&&e.ins.t==='S'&&e.addr==null);if(st)w=`Waiting for older store #${st.id} to work out its address. Until then the core can't tell whether this load reads the same memory.`}
    if(!w){const cls=grp(I);u=S.units.find(x=>x.cls===cls&&x.last!==c&&x.busy<=c);if(!u)w=cls==='alu'?'Both integer units are taken this cycle.':`The ${UNITS.find(x=>x[1]===cls)[0]} unit is busy.`}
    if(w){d.wait=w;if(inp)d.wI=(d.wI||0)+1;else d.wU=(d.wU||0)+1;if(!S.cfg.ooo)block=d;continue}
    exec(S,d,u,c);out.push(d);
  }
  return out;
}

function step(S){
  if(S.done)return;
  const c=++S.cycle,cfg=S.cfg,sn=S.sn={};
  S.cm=[];S.act=new Set();S.redir=null;S.btbHot=[];S.btbNew=[];S.fdrop=[];S.fdropWhy='';S.memEv=[];S.predPc=null;S.updPc=null;S.excNow=null;
  // 8 commit: oldest first, in program order; an exception is taken here
  let n=0;
  while(n<cfg.w&&S.rob[0]?.st==='WB'&&S.rob[0].wbAt<c){
    const d=S.rob[0],I=d.ins;
    if(d.exc){
      S.rob.shift();d.st='EXC';d.cAt=c;mark(d,c,'!');S.st.exc++;
      if(d.pd!=null){S.free.push(d.pd);S.pw[d.pd]=null}
      const k=squash(S,()=>true,c,{id:d.id,why:'exception'}),h=S.P.labels.handler;
      S.pc=h!=null?h:S.P.prog.length;S.excNow={d,k,h};S.act.add('exc');
      break;
    }
    S.rob.shift();n++;
    if(I.t==='S'){S.mem[d.addr]=d.sval;storeLine(S,d.addr,c);S.memEv.push(`#${d.id} sw wrote ${d.sval} to ${hex(d.addr)} as it committed`)}
    if(d.pd!=null){S.cmap[I.rd]=d.pd;if(d.old)S.free.push(d.old)}
    d.st='C';d.cAt=c;mark(d,c,'C');S.st.commit++;S.cm.push(d);S.act.add(I.t==='S'?'store':'commit');
  }
  S.free.sort((a,b)=>a-b);
  if(S.excNow){const{d,k,h}=S.excNow;sn.com=`#${d.id} ${d.ins.op} raised an exception (${d.exc}) as it reached the head of the reorder buffer. It and the ${k} younger instructions are thrown away, so the registers hold exactly the values from before it. `+(h!=null?`Fetch jumps to the handler at ${hex(h*4)}.`:'There is no "handler:" label, so the program stops.')}
  else sn.com=S.cm.length?`Retired ${S.cm.map(d=>`#${d.id} ${d.ins.op}`+(d.pd!=null?` (x${d.ins.rd} = ${d.val}, frees p${d.old})`:'')).join(', ')} in program order. ${S.cm.length>1?'These results are':'This result is'} now permanent.`:S.rob.length?`Waiting: the oldest instruction, #${S.rob[0].id} ${S.rob[0].ins.op}, hasn't finished, and nothing may retire ahead of it.`:'Nothing in flight.';
  // 7 write back: results go on the common data bus into the physical register file
  const wbT=[],fin=[];for(const u of S.units)for(const d of u.ops)if(d.doneAt===c)fin.push(d);
  fin.sort((a,b)=>a.id-b.id);
  for(const d of fin){
    if(d.st==='X')continue;
    const u=S.units.find(u=>u.ops.includes(d));u.ops.splice(u.ops.indexOf(d),1);
    d.st='WB';d.wbAt=c;mark(d,c,'W');S.act.add('cdb');S.act.add('cdb:'+grp(d.ins));
    const I=d.ins;
    if(d.pd!=null)S.prf[d.pd]=d.val;
    if(d.exc){wbT.push(`#${d.id} ${I.op} hit a problem (${d.exc}). It is only marked for now; the exception is taken when it reaches commit`);continue}
    wbT.push(`#${d.id} `+(d.pd!=null?`x${I.rd} = ${d.val} into p${d.pd}`:I.t==='B'?`${I.op} ${d.taken?'taken':'not taken'}${d.next!==d.predNext?(d.btbMiss?', guessed wrong: it was not in the branch target buffer, so fetch did not know it was a branch and carried straight on':', guessed wrong'):', guessed right'}${d.taken&&S.btbNew.length?'; it is added to the branch target buffer':''}`:`${I.op} done`));
    if(I.t==='B'||I.t==='J'){S.act.add('br');
      if(I.t==='B'){S.updPc=I.pc;S.st.br++;const k=I.pc&15;S.pred[k]=Math.max(0,Math.min(3,S.pred[k]+(d.taken?1:-1)));if(d.taken)btbPut(S,I)}
      if(d.next!==d.predNext){S.st.mis++;d.mis=1;S.act.add('mis');const k=squash(S,e=>e.id>d.id,c,{id:d.id,why:'branch'});S.pc=d.next;S.redir={by:d.id,to:d.next,k}}
    }
  }
  sn.wb=wbT.length?`${wbT.join('; ')}. Broadcast on the common data bus to the reorder buffer and any station waiting for it.`:'Nothing finished this cycle.';
  // 5 execute
  const run=[];for(const u of S.units)for(const d of u.ops)if(d.issueAt<c){mark(d,c,'E');run.push(d)}
  sn.ex=run.length?`Working on ${run.map(d=>`#${d.id} ${d.ins.op} (cycle ${c-d.issueAt} of ${d.lat})`).join(', ')}.`:'All units are idle.';
  // 4 issue
  const iss=issue(S,c);
  {const left=S.iq.filter(e=>!iss.includes(e));let t=iss.length?`Sent ${iss.map(d=>`#${d.id} ${d.ins.op} to ${d.fu}`).join(', ')}.`:left.length?`Nothing can go yet. #${left[0].id}: ${left[0].wait}`:'The stations are empty.';
   const jump=iss.find(d=>left.some(e=>e.id<d.id));if(jump&&cfg.ooo)t+=` #${jump.id} went ahead of older #${left.find(e=>e.id<jump.id).id}, which is still waiting: that is out-of-order execution.`;else if(iss.length&&left.length)t+=` ${left.length} still waiting.`;sn.iss=t}
  // 3 rename and dispatch
  const ren=[];let stall='';
  while(S.dl.length&&ren.length<cfg.w){
    const d=S.dl[0],g=grp(d.ins);
    if(S.rob.length>=cfg.rob)stall=`The reorder buffer is full (${cfg.rob} entries); it waits for the oldest instruction to commit.`;
    else if(!d.early&&S.iq.filter(e=>grp(e.ins)===g).length>=cfg.iq)stall=`The ${GN[g]} reservation stations are all taken (${cfg.iq}).`;
    else if(hasDest(d.ins)&&!S.free.length)stall=`No free physical registers: all ${cfg.prf} are in use until an older instruction commits and frees one.`;
    if(stall){d.wait=stall;break}
    S.dl.shift();
    d.src=SRC[d.ins.t].map(f=>{const r=d.ins[f];if(!r)return{r,p:0,val:0,tag:null};const p=S.map[r],pr=S.pw[p];return pr&&(pr.st==='IQ'||pr.st==='EX')?{r,p,val:0,tag:pr,from:pr.id}:{r,p,val:S.prf[p],tag:null,from:pr?.id}});
    d.deps=[...new Set(d.src.map(s=>s.from).filter(Boolean))];
    if(hasDest(d.ins)){d.old=S.map[d.ins.rd];d.pd=S.free.shift();S.map[d.ins.rd]=d.pd;S.pw[d.pd]=d}
    d.wait='';d.rC=c;S.rob.push(d);mark(d,c,'R');ren.push(d);
    if(d.early){d.st='WB';d.wbAt=c;continue}
    d.st='IQ';S.iq.push(d);
    S.act.add('op:'+g);if(d.src.some(s=>s.r&&!s.tag))S.act.add('opnd:'+g);
  }
  sn.ren=ren.length?`Renamed ${ren.map(d=>`#${d.id} ${d.ins.op}`+(d.pd!=null?` (x${d.ins.rd} → p${d.pd})`:'')).join(', ')}: ${ren.length>1?'each gets':'it gets'} a reorder buffer slot${ren.some(d=>d.pd!=null)?' and a free physical register for its result':''}, then goes to a reservation station.`+(stall?` Then stalled: ${stall}`:''):stall?`Stalled. ${stall}`:'Nothing to rename.';
  // 2 decode
  if(!S.dl.length&&S.fl.length){S.dl=S.fl;S.fl=[];for(const d of S.dl){d.st='D';d.wait='';mark(d,c,'D')}sn.dec=`Decoded ${S.dl.map(d=>`#${d.id} ${d.ins.op}`).join(', ')}: worked out each operation and the registers it uses.`+earlyBr(S,c,cfg)}
  else{for(const d of S.fl)d.wait='Waiting for the decode stage, which still holds older instructions.';sn.dec=S.dl.length?`Holding ${S.dl.map(d=>`#${d.id}`).join(', ')} because rename is stalled.`:'Empty.'}
  // 1 fetch, following the branch predictor
  const pc0=S.pc;
  // a redirect from decode comes too late for this cycle's fetch, which has already read the next group on the old path
  const late=S.redir&&S.redir.seq!=null;
  if(late){for(let p=S.redir.seq;p<S.redir.seq+cfg.w&&p<S.P.prog.length;p++)S.fdrop.push(S.P.prog[p]);S.fdropWhy='redirect';S.st.fdrop=(S.st.fdrop||0)+S.fdrop.length;
    sn.fetch=S.fdrop.length?`This cycle's fetch had already read ${hex(S.fdrop[0].pc*4)}${S.fdrop.length>1?`–${hex(S.fdrop.at(-1).pc*4)}`:''} on the old path before decode's redirect arrived, so that group is thrown away. Fetch reads ${hex(S.pc*4)} next cycle.`:'Nothing fetched: fetch waits for the redirect.'}
  else if(!S.fl.length){
    const got=[];
    for(let k=0;k<cfg.w&&S.pc<S.P.prog.length;k++){
      const I=S.P.prog[S.pc],d={id:S.all.length+1,ins:I,st:'F',wait:'',ev:{},fC:c};S.all.push(d);
      let known=true;
      if(I.t==='J'||I.t==='B'){S.st.btbLook++;known=btbHas(S,I.pc);if(known)S.st.btbHit++;else d.btbMiss=1;if(cfg.btb)S.btbHot.push(I.pc%cfg.btb)}
      const t=known&&(I.t==='J'||(I.t==='B'&&(cfg.bp==='t'||(cfg.bp==='2bit'&&S.pred[I.pc&15]>=2))));
      d.predT=t;d.predNext=t?I.target:I.pc+1;S.pc=d.predNext;
      S.fl.push(d);mark(d,c,'F');got.push(d);
      // the fetch group is read as a whole; the slots behind a taken jump or branch are dropped at once
      if(t){for(let j=k+1,p=I.pc+1;j<cfg.w&&p<S.P.prog.length;j++,p++)S.fdrop.push(S.P.prog[p]);S.fdropWhy=lbWhy(I);S.st.fdrop=(S.st.fdrop||0)+S.fdrop.length;break}
    }
    if(got.length){S.act.add('fetch');const lb=got.at(-1),br=got.find(d=>d.ins.t==='B');if(br)S.predPc=br.ins.pc;
      sn.fetch=`Fetched ${got.map(d=>`#${d.id} ${d.ins.op}`).join(', ')} from ${hex(pc0*4)}.`+(br&&br.btbMiss?` #${br.id} ${br.ins.op} is not in the branch target buffer, so fetch does not know it is a branch and carries straight on.`:br?` #${br.id} ${br.ins.op} is ${cfg.btb?'in the branch target buffer, and ':''}the branch predictor guesses it ${br.predT?`taken, so fetch jumps to ${hex(br.predNext*4)}`:'not taken, so fetch carries straight on'}.`:'')+(got.find(d=>d.ins.t==='J'&&d.btbMiss)?` #${got.find(d=>d.ins.t==='J').id} j is not in the branch target buffer, so fetch does not know it is a jump and carries straight on; decode will catch it.`:lb.ins.t==='J'?` #${lb.id} j is ${cfg.btb?'in the branch target buffer':'a jump'}, so fetch continues at its target, ${hex(S.pc*4)}.`:'')+(S.fdrop.length?` The fetch group also read ${S.fdrop.length===1?'the next slot':`the next ${S.fdrop.length} slots`} (${S.fdrop.map(I=>hex(I.pc*4)).join(', ')}), but ${S.fdrop.length===1?'it is':'they are'} behind the ${lb.ins.t==='J'?'jump':'branch guessed taken'}, so ${S.fdrop.length===1?'it is':'they are'} dropped straight away, before decode. That fetch bandwidth is lost this cycle.`:'')}
    else sn.fetch='Nothing left to fetch.';
  }else sn.fetch='Stalled: decode still holds older instructions.';
  if(S.redir)sn.fetch=(S.redir.jdec?`Decode found that #${S.redir.by} is a jump fetch did not know about: ${S.redir.k?`the ${S.redir.k} instruction${S.redir.k>1?'s':''} fetched after it ${S.redir.k>1?'were':'was'} thrown away, and `:''}fetch restarts at its target, ${hex(S.redir.to*4)}. `+(late?'':''):`Branch #${S.redir.by} was guessed wrong${S.redir.early?' (found out in decode)':''}: the ${S.redir.k} instructions fetched after it were thrown away, and fetch restarts at ${hex(S.redir.to*4)}. `)+(sn.fetch==='Nothing left to fetch.'?'':sn.fetch);
  if(S.excNow)sn.fetch=`Exception: the front end was flushed${S.excNow.h!=null?` and fetch restarts at the handler, ${hex(S.excNow.h*4)}. `+(sn.fetch.startsWith('Fetched')?sn.fetch:''):', and fetching stops.'}`;
  {const f=S.cache.flat().find(w=>w.v&&w.f>c);sn.mem=S.memEv.length?S.memEv.join('; ')+'.':f?`Waiting for line ${hex(f.ln<<4)} to arrive from main memory in cycle ${f.f}.`:'No memory access.'}
  if(S.pc>=S.P.prog.length&&!S.fl.length&&!S.dl.length&&!S.rob.length)S.done=true;
}
function runAll(P,cfg){const S=init(P,cfg);while(!S.done&&S.cycle<MAXC)step(S);return S}
