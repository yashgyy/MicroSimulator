/* ---------- assembler ---------- */
function parse(src){
  const labels={},mem={},errs=[],pend=[],prog=[],labAt={};
  const num=s=>{const v=Number(String(s).trim());if(!Number.isInteger(v))throw `"${s}" is not a whole number`;return v|0};
  const dec=s=>{const v=Number(String(s).trim());if(!String(s).trim()||!Number.isFinite(v))throw `"${s}" is not a number`;return Number.isInteger(v)?v|0:v};
  let fp=false;
  const reg=(s,k='x')=>{s=s.trim().toLowerCase();if(k==='x'&&s==='zero')return 0;const m=/^([xf])(\d{1,2})$/.exec(s);if(!m||+m[2]>=REGS||m[1]!==k)return -1;if(k==='f')fp=true;return (k==='f'?REGS:0)+ +m[2]};
  src.split('\n').forEach((raw,ln)=>{
    let s=raw.replace(/#.*$/,'').trim(),m;
    while((m=/^([A-Za-z_]\w*):\s*/.exec(s))){labels[m[1]]=pend.length;(labAt[pend.length]??=[]).push(m[1]);s=s.slice(m[0].length)}
    if(!s)return;
    if(/^\.data\b/i.test(s)){try{const p=s.split(/[\s,]+/).slice(1);const a=num(p[0]);if(a%4)throw 'the address must be a multiple of 4';p.slice(1).forEach((v,i)=>mem[a+4*i]=dec(v))}catch(e){errs.push(`Line ${ln+1}: ${e}`)}return}
    const sp=s.search(/\s/),op=(sp<0?s:s.slice(0,sp)).toLowerCase(),args=sp<0?[]:s.slice(sp).split(',').map(x=>x.trim()).filter(Boolean);
    pend.push({op,args,ln});
  });
  for(const p of pend){
    const D=OPS[p.op];
    if(!D){errs.push(`Line ${p.ln+1}: unknown instruction "${p.op}"`);prog.push(null);continue}
    const a=p.args,I={op:p.op,t:D[0],ln:p.ln,pc:prog.length,rd:0,rs1:0,rs2:0,imm:0,target:0,labels:labAt[prog.length]||[]};
    const need={R:3,I:3,LI:2,L:2,S:2,B:3,J:1,C:1,RT:0,CV:2,MV:2}[I.t],K=D[3]||'xxx';
    try{
      if(a.length!==need)throw need?`${p.op} takes ${need} operand${need>1?'s':''}`:`${p.op} takes no operands`;
      const R=(i,f,k='x')=>{const r=reg(a[i],k);if(r<0)throw k==='f'?`"${a[i]}" is not a floating-point register (${p.op} uses f0 to f15)`:`"${a[i]}" is not an integer register (x0 to x15)`;I[f]=r};
      const lab=s=>{if(!Object.hasOwn(labels,s))throw `there is no label "${s}"`;return labels[s]};
      switch(I.t){
        case'R':R(0,'rd',K[0]);R(1,'rs1',K[1]);R(2,'rs2',K[2]);break;
        case'I':R(0,'rd');R(1,'rs1');I.imm=num(a[2]);break;
        case'LI':R(0,'rd',K[0]);I.imm=K[0]==='f'?dec(a[1]):num(a[1]);break;
        case'MV':R(0,'rd');R(1,'rs1');break;
        case'CV':{const k=reg(a[0],'f')>=0?'f':'x';R(0,'rd',k);R(1,'rs1',k==='f'?'x':'f');break}
        case'L':case'S':{R(0,I.t==='L'?'rd':'rs2',K[0]);const m=/^(.*)\((.+)\)$/.exec(a[1]);if(!m)throw 'write the address as offset(register), like 4(x1)';I.imm=m[1].trim()?num(m[1]):0;const r=reg(m[2]);if(r<0)throw `"${m[2]}" is not a register`;I.rs1=r;break}
        case'B':R(0,'rs1');R(1,'rs2');I.target=lab(a[2]);break;
        case'J':I.target=lab(a[0]);break;
        case'C':I.rd=1;I.target=lab(a[0]);break;
        case'RT':I.rs1=1;break;
      }
    }catch(e){errs.push(`Line ${p.ln+1}: ${e}`)}
    I.text=p.op+(a.length?' '+a.join(', '):'');prog.push(I);
  }
  return {prog,mem,errs,labels,endLabels:labAt[prog.length]||[],fp};
}

/* ---------- the core ----------
   Renaming uses a physical register file: a map from each architectural register
   to a physical one, a committed map, and a free list. Each instruction that writes
   a register takes a free physical register at rename and frees the previous one
   when it commits. Exceptions are recorded when they happen and taken at commit. */
function init(P,cfg){
  const N=cfg.prf,FN=cfg.fprf||32,m0=Array.from({length:NA},(_,r)=>r<REGS?r:N+r-REGS);NPRF=N;
  return {P,cfg,cycle:0,pc:0,
    map:[...m0],cmap:[...m0],free:Array.from({length:N-REGS},(_,i)=>REGS+i),ffree:Array.from({length:FN-REGS},(_,i)=>N+REGS+i),prf:Array(N+FN).fill(0),pw:Array(N+FN).fill(null),
    rob:[],iq:[],fl:[],dl:[],fdrop:[],units:UNITS.map(([name,cls,k])=>({name,cls,k,ops:[],last:-1,busy:0})),
    mem:{...P.mem},cache:[0,1,2,3].map(()=>[{v:0},{v:0}]),lru:0,pred:Array(16).fill(1),all:[],
    act:new Set(),cm:[],redir:null,sn:{},memEv:[],excNow:null,predPc:null,updPc:null,
    btb:Array(cfg.btb||0).fill(null),btbHot:[],btbNew:[],ras:[],rasC:[],rasEv:[],lastT:{},cacheEv:[],
    touch:{},ldWait:{},fPc0:null,fGot:[],init0:m0.slice(),cBy:[],rc:Array(N+FN).fill(0).map((_,p)=>m0.includes(p)?1:0),st:{commit:0,br:0,mis:0,hit:0,miss:0,fwd:0,squash:0,exc:0,replay:0,btbLook:0,btbHit:0,late:0,ret:0,retMis:0},done:!P.prog.length};
}
const mark=(d,c,L)=>{d.ev[c]=L};
// integer and FP physical registers have separate free lists
const freeOf=(S,r)=>isF(r)?S.ffree:S.free,give=(S,p)=>(p<S.cfg.prf?S.free:S.ffree).push(p);
// a physical register is freed only when no committed register name points at it any more
const rel=(S,p)=>{S.rc[p]=Math.max(0,(S.rc[p]||0)-1);if(S.rc[p])return false;give(S,p);return true};
const ready=(s,c)=>!s.tag||(s.tag.readyAt!=null&&c>=s.tag.readyAt);
const val=s=>s.tag?s.tag.val:s.val;
const victim=set=>set.find(x=>!x.v)||set.reduce((a,b)=>a.u<b.u?a:b);
const badAddr=a=>a<0||a>=MEMTOP||a%4!==0;
const archVal=(S,r)=>S.prf[S.cmap[r]];

function look(S,addr,c){
  const ln=addr>>4,set=S.cache[ln&3],t=ln>>2;S.lru++;
  let w=set.find(x=>x.v&&x.t===t);
  const si=ln&3;
  if(w){w.u=S.lru;const left=w.f-(c+1),way=set.indexOf(w);
    if(left>HIT){S.st.miss++;return{lat:left,kind:'wait',set:si,way,ln,arrive:w.f,note:`L1 miss, but line ${hex(ln<<4)} is already on its way from memory (cycle ${w.f})`}}
    S.st.hit++;return{lat:HIT,kind:'hit',set:si,way,ln,note:`L1 hit in set ${si}, way ${way}`}}
  S.st.miss++;w=victim(set);const old=w.v?w.ln:null;Object.assign(w,{v:1,t,ln,u:S.lru,f:c+1+S.cfg.miss,fill:1});
  return{lat:S.cfg.miss,kind:'miss',set:si,way:set.indexOf(w),ln,old,arrive:w.f,note:`L1 miss in set ${si}: line ${hex(ln<<4)}–${hex((ln<<4)+15)} is requested from main memory${old!=null?`, replacing ${hex(old<<4)}`:''}`};
}
function storeLine(S,addr,c){
  const ln=addr>>4,set=S.cache[ln&3],t=ln>>2;S.lru++;
  let w=set.find(x=>x.v&&x.t===t);
  const hit=!!w;
  if(!w){w=victim(set);Object.assign(w,{v:1,t,ln,f:c})}
  w.u=S.lru;return{set:ln&3,way:set.indexOf(w),hit};
}

// throw away every instruction that matches, give back its physical register, and rebuild the map
function squash(S,young,c,by){
  let k=0;
  const kill=d=>{if(d.st==='X')return;d.st='X';d.by=by;mark(d,c,'X');if(d.pd!=null&&!d.elim){give(S,d.pd);S.pw[d.pd]=null}k++};
  for(const q of['rob','iq','fl','dl']){S[q].filter(young).forEach(kill);S[q]=S[q].filter(d=>!young(d))}
  for(const u of S.units){u.ops.filter(young).forEach(d=>{kill(d);if(BLOCK.has(d.ins.op))u.busy=c});u.ops=u.ops.filter(d=>!young(d))}
  S.map=[...S.cmap];for(const d of S.rob)if(d.pd!=null)S.map[d.ins.rd]=d.pd;
  // the return address stack goes back to how it was just after the instruction that caused the flush
  if(S.cfg.ras){if(by.why==='exception')S.ras=[...S.rasC];else{const b=S.all[by.id-1];if(b?.rasAfter)S.ras=[...b.rasAfter]}}
  S.free.sort((a,b)=>a-b);S.ffree.sort((a,b)=>a-b);S.st.squash+=k;
  return k;
}

/* beq / bne only ask "are these two values equal?", which is quick to check. With the
   setting on, decode checks them straight away when both values are already known. */
function earlyBr(S,c,cfg){
  const out=[];
  for(let i=0;i<S.dl.length;i++){
    const d=S.dl[i],I=d.ins;
    if(isJmp(I)&&d.btbMiss){
      let to=I.target,extra='';
      if(I.t==='C'){rasPush(S,I.pc+1,d);if(cfg.ras)extra=` It also pushes the return address, ${hex((I.pc+1)*4)}, onto the return address stack.`}
      if(I.t==='RT'){btbPut(S,I,null);S.st.late++;
        const g=cfg.ras&&S.ras.length?S.ras.pop():null;
        if(g==null){if(cfg.ras)S.rasEv.push({k:'empty',id:d.id});d.rasSrc='none';out.push(` #${d.id} ret: decode sees that it is a return, but ${cfg.ras?'the return address stack is empty':'there is no return address stack'}, so there is no guess for where it goes back to. Fetch carries on, and the ret is checked when it reads x1.`);continue}
        S.rasEv.push({k:'pop',v:g,id:d.id});d.rasSrc='ras';to=g}
      else{btbPut(S,I);S.st.late++}
      if(cfg.ras)d.rasAfter=[...S.ras];
      d.predNext=to;S.act.add('jdec');
      const n=squash(S,e=>e.id>d.id,c,{id:d.id,why:'jump'});S.redir={by:d.id,to,k:n,jdec:1,seq:S.pc};S.pc=to;
      out.push(` #${d.id} ${I.op}: decode sees that it is a ${I.t==='C'?'call':I.t==='RT'?'return':'jump'}. Fetch did not know, because it was not in the branch target buffer, so it carried straight on; ${n?`the ${n} instruction${n>1?'s':''} fetched after it ${n>1?'are':'is'} thrown away, `:''}${I.t==='RT'?`it pops ${hex(to*4)} off the return address stack, and fetch is redirected there`:`fetch is redirected to ${hex(to*4)}`}. The ${I.op} is added to the branch target buffer.`+extra);
      break;
    }
    if(!cfg.eb||(I.op!=='beq'&&I.op!=='bne'))continue;
    const known=r=>{if(!r)return true;if(S.dl.slice(0,i).some(e=>hasDest(e.ins)&&e.ins.rd===r))return false;const pr=S.pw[S.map[r]];return !pr||pr.st==='WB'||pr.st==='C'};
    if(!known(I.rs1)||!known(I.rs2)){out.push(` #${d.id} ${I.op} can't be checked here: ${RN(known(I.rs1)?I.rs2:I.rs1)} is still being computed, so it goes on to execute like any other branch.`);continue}
    const v1=I.rs1?S.prf[S.map[I.rs1]]:0,v2=I.rs2?S.prf[S.map[I.rs2]]:0;
    d.early=1;d.taken=OPS[I.op][2](v1,v2);d.next=d.taken?I.target:I.pc+1;d.note='resolved in decode';
    S.updPc=I.pc;S.st.br++;S.st.early=(S.st.early||0)+1;const k=I.pc&15;S.pred[k]=Math.max(0,Math.min(3,S.pred[k]+(d.taken?1:-1)));if(d.taken)btbPut(S,I);
    S.act.add('ebr');
    let t=` #${d.id} ${I.op}: ${VR(I.rs1,v1)} and ${VR(I.rs2,v2)} are already known, so decode checks the branch now: ${d.taken?'taken':'not taken'}`;
    if(d.next!==d.predNext){S.st.mis++;d.mis=1;S.act.add('mis');const n=squash(S,e=>e.id>d.id,c,{id:d.id,why:'branch'});S.redir={by:d.id,to:d.next,k:n,early:1,seq:S.pc};S.pc=d.next;out.push(t+`, so the guess was wrong. Fetch is redirected right away, instead of waiting for execute.`);break}
    out.push(t+', the guess was right.');
  }
  return out.join('');
}

/* branch target buffer: tells fetch which addresses hold a branch or jump, and where it goes.
   Size 0 means perfect: fetch always knows. */
const lbWhy=I=>isJmp(I)?'jump':'taken';
function btbHas(S,pc){const n=S.cfg.btb;if(!n)return true;const e=S.btb[pc%n];return !!e&&e.pc===pc}
function btbPut(S,I,target=I.target){const n=S.cfg.btb;if(!n)return;const k=I.pc%n;if(btbHas(S,I.pc)){if(target!=null)S.btb[k].target=target;return}S.btb[k]={pc:I.pc,op:I.op,target,old:S.btb[k]};S.btbNew.push(k)}
/* return address stack: call pushes the address after it, ret pops the top to guess where it goes back to.
   Size 0 means off: ret then uses the target the branch target buffer saw last time. */
function rasPush(S,v,d){const n=S.cfg.ras;if(!n)return;let lost=null;if(S.ras.length>=n)lost=S.ras.shift();S.ras.push(v);S.rasEv.push({k:'push',v,id:d.id,lost})}
function retGuess(S,I,d){
  if(S.cfg.ras){if(S.ras.length){const v=S.ras.pop();S.rasEv.push({k:'pop',v,id:d.id});return{to:v,src:'ras'}}S.rasEv.push({k:'empty',id:d.id})}
  const t=S.cfg.btb?S.btb[I.pc%S.cfg.btb]?.target:S.lastT[I.pc];
  return t!=null?{to:t,src:'btb'}:null;
}
function fetchNote(S,got,pc0,cfg){
  let t=`The PC is ${hex(pc0*4)}: the L1 instruction cache hands over ${got.length>1?'the instructions there':'the instruction there'}, and fetch takes ${got.map(d=>`#${d.id} ${d.ins.op}`).join(', ')}.`;
  for(const d of got){const I=d.ins;if(!isCtl(I))continue;
    if(d.btbMiss){t+=` #${d.id} ${I.op} is not in the branch target buffer, so fetch does not know it is a ${I.t==='B'?'branch':I.t==='C'?'call':I.t==='RT'?'return':'jump'} and carries straight on${I.t==='B'?'':'; decode will catch it'}.`;continue}
    const inB=cfg.btb?'is in the branch target buffer':'is known';
    if(I.t==='B')t+=` #${d.id} ${I.op} ${cfg.btb?'is in the branch target buffer, and ':'is a branch: '}the branch predictor guesses it ${d.predT?`taken, so fetch jumps to ${hex(d.predNext*4)}`:'not taken, so fetch carries straight on'}.`;
    else if(I.t==='J')t+=` #${d.id} j ${inB}, so fetch continues at its target, ${hex(d.predNext*4)}.`;
    else if(I.t==='C')t+=` #${d.id} call ${inB}: fetch jumps to ${hex(d.predNext*4)}${cfg.ras?` and pushes the return address, ${hex((I.pc+1)*4)}, onto the return address stack`:''}.`;
    else t+=` #${d.id} ret: `+(d.rasSrc==='ras'?`fetch pops ${hex(d.predNext*4)} off the return address stack and continues there, without waiting for x1.`:d.rasSrc==='btb'?`${cfg.ras?'the return address stack is empty, so ':'there is no return address stack, so '}fetch guesses it goes where it went last time, ${hex(d.predNext*4)}.`:`fetch has no guess for where it goes back to, so it carries straight on.`);
  }
  if(S.fdrop.length){const n=S.fdrop.length;t+=` The fetch group also read ${n===1?'the next slot':`the next ${n} slots`} (${S.fdrop.map(I=>hex(I.pc*4)).join(', ')}), but ${n===1?'it is':'they are'} behind the ${S.fdropWhy==='jump'?got.at(-1).ins.op:'branch guessed taken'}, so ${n===1?'it is':'they are'} dropped straight away, before decode. That fetch bandwidth is lost this cycle.`}
  return t;
}

function exec(S,d,u,c){
  const I=d.ins,D=OPS[I.op],[a,b]=d.src.map(val);let lat=LAT[D[1]]||1;d.note='';
  switch(I.t){
    case'R':if((I.op==='div'||I.op==='fdiv')&&b===0){d.exc='divide by zero';d.val=0;d.note='divide by zero!'}else d.val=D[2](a,b);break;
    case'I':d.val=D[2](a,I.imm);break;
    case'LI':d.val=I.imm;break;
    case'MV':d.val=a;break;
    case'CV':d.val=isF(I.rd)?a:Math.trunc(a)|0;d.note=isF(I.rd)?`${a} as a decimal`:`${fv(a,1)} cut to a whole number`;break;
    case'B':d.taken=D[2](a,b);d.next=d.taken?I.target:I.pc+1;break;
    case'J':d.taken=true;d.next=I.target;break;
    case'C':d.val=(I.pc+1)*4;d.taken=true;d.next=I.target;d.note=`return address ${hex(d.val)}`;break;
    case'RT':{const t=a/4;if(a%4||t<0||t>S.P.prog.length){d.exc=`bad return address ${hex(a)}`;d.next=I.pc+1;d.note=d.exc}else{d.taken=true;d.next=t;d.note=`back to ${hex(a)}`}break}
    case'S':d.addr=a+I.imm;d.sval=b;lat=1;if(badAddr(d.addr)){d.exc=`bad address ${hex(d.addr)}`;d.note=d.exc}else d.note=`address ${hex(d.addr)}`;break;
    case'L':{d.addr=a+I.imm;
      if(badAddr(d.addr)){d.exc=`bad address ${hex(d.addr)}`;d.val=0;lat=1;d.note=d.exc;break}
      d.past=S.rob.filter(e=>e.id<d.id&&e.ins.t==='S'&&e.addr==null).map(e=>e.id);
      const st=[...S.rob].reverse().find(e=>e.id<d.id&&e.ins.t==='S'&&e.addr===d.addr&&!e.exc);d.fromSt=st?st.id:0;
      const asT=v=>I.op==='flw'?(+v||0):v|0;
      if(st){d.lsrc='st';d.val=asT(st.sval);lat=2;S.st.fwd++;d.note=`value forwarded from store #${st.id}`;d.from=`store #${st.id}, forwarded (no cache access)`;S.cacheEv.push({k:'fwd',id:d.id,addr:d.addr,val:d.val,from:st.id});S.memEv.push(`#${d.id} ${I.op} ${hex(d.addr)}: took the value ${fv(d.val)} from store #${st.id}, no cache access needed`)}
      else{const r=look(S,d.addr,c);d.lsrc=r.kind;d.val=asT(S.mem[d.addr]);lat=1+r.lat;d.note=r.note+(d.past.length?` · went ahead of store #${d.past.join(', #')}`:'');S.act.add('mem');S.touch[d.addr]={k:'r',id:d.id,c,val:d.val};
        d.from=r.kind==='hit'?`L1 cache, set ${r.set} way ${r.way} (hit)`:`main memory, via the L1 data cache (miss; the line arrives in cycle ${r.arrive})`;
        S.cacheEv.push({k:r.kind,id:d.id,addr:d.addr,val:d.val,set:r.set,way:r.way,ln:r.ln,arrive:r.arrive});
        S.memEv.push(`#${d.id} ${I.op} ${hex(d.addr)}: `+(r.kind==='hit'?`${r.note}: read ${fv(d.val)} from the cache (${r.lat} cycles)`:`${r.note}; the value ${fv(d.val)} reaches the load in ${r.lat} cycles`))}}
  }
  u.last=c;if(BLOCK.has(I.op))u.busy=c+lat;
  Object.assign(d,{issueAt:c,lat,readyAt:c+lat,doneAt:c+lat+1,fu:u.name,st:'EX',wait:''});
  u.ops.push(d);S.iq.splice(S.iq.indexOf(d),1);mark(d,c,'I');S.act.add('iss:'+grp(I));
}

function issue(S,c){
  let block=null;const out=[];
  for(const d of S.iq.slice()){
    if(block){d.wait=`In-order issue: stuck behind #${block.id}, which isn't ready yet.`;d.wU=(d.wU||0)+1;continue}
    const I=d.ins,D=OPS[I.op];let w=null,u=null,inp=false;
    for(const s of d.src)if(!ready(s,c)){w=`Waiting for ${RN(s.r)} (${PN(s.p)}) from #${s.tag.id} ${s.tag.ins.op}${s.tag.readyAt!=null?`, which delivers it in cycle ${s.tag.readyAt}`:", which hasn't started yet"}.`;inp=true;break}
    if(!w&&I.t==='L'&&(!S.cfg.spec||S.ldWait[I.pc])){const st=S.rob.find(e=>e.id<d.id&&e.ins.t==='S'&&e.addr==null);if(st)w=S.cfg.spec?`Waiting for older store #${st.id} to work out its address. This load was replayed before, so the core now makes it wait.`:`Waiting for older store #${st.id} to work out its address. Until then the core can't tell whether this load reads the same memory.`}
    if(!w){const k=D[1];u=S.units.find(x=>x.k.includes(k)&&x.last!==c&&x.busy<=c);if(!u)w=k==='alu'?'Both integer units are taken this cycle.':`The ${UNITS.find(x=>x[2].includes(k))[0]} unit is busy.`}
    if(w){d.wait=w;if(inp)d.wI=(d.wI||0)+1;else d.wU=(d.wU||0)+1;if(!S.cfg.ooo)block=d;continue}
    exec(S,d,u,c);out.push(d);
  }
  return out;
}

// why each commit freed a register, or didn't: in full for the first, briefly for the rest
function comWhy(S){
  let full=1;
  return S.cm.filter(d=>d.pd!=null&&d.old!=null&&d.old!==d.pd).map(d=>{
    const r=RN(d.ins.rd),o=PN(d.old),b=d.oldBy,was=b?(b.zero?`the 0 that #${b.id} ${b.ins.op} set`:b.elim?`the old ${r}, copied by #${b.id} ${b.ins.op}`:`the old ${r}, from #${b.id} ${b.ins.op}`):`${r}’s starting value`;
    const users=[...Array(NA).keys()].filter(q=>S.cmap[q]===d.old).map(RN);
    if(!d.freed)return d.old===0?'':` ${o} held ${was}, but it isn’t freed: ${users.join(' and ')} still point${users.length>1?'':'s'} at it.`;
    const gone=S.cm.find(e=>e.id>d.id&&e.old===d.pd&&e.freed),now=d.zero?`${r} now points at p0`:`${PN(d.pd)} now holds ${r}`;
    if(full){full=0;return ` ${o} held ${was}${b?'':', from before the program ran'}. Now that the new ${r} in ${PN(d.pd)} is permanent, nothing can ever read the old one, so ${o} goes back to the free list.`+(gone?` (${PN(d.pd)} is replaced too, by #${gone.id} in this same cycle.)`:` ${PN(d.pd)} itself stays: it holds ${r} until a later write to ${r} commits.`)}
    return ` Likewise ${o} (${was}) is freed, and ${now}.`;
  }).join('');
}
function step(S){
  if(S.done)return;
  const c=++S.cycle,cfg=S.cfg,sn=S.sn={};
  S.cm=[];S.act=new Set();S.redir=null;S.fPc0=null;S.fGot=[];S.btbHot=[];S.btbNew=[];S.fdrop=[];S.fdropWhy='';S.rasEv=[];S.cacheEv=[];S.memEv=[];S.predPc=null;S.updPc=null;S.excNow=null;
  S.cache.forEach((set,si)=>set.forEach((w,way)=>{if(w.v&&w.fill&&w.f===c){w.fill=0;S.cacheEv.push({k:'fill',set:si,way,ln:w.ln});S.memEv.push(`Line ${hex(w.ln<<4)}–${hex((w.ln<<4)+15)} arrived from main memory and was written into set ${si}, way ${way}`)}}));
  // 8 commit: oldest first, in program order; an exception is taken here
  let n=0;
  while(n<cfg.w&&S.rob[0]?.st==='WB'&&S.rob[0].wbAt<c){
    const d=S.rob[0],I=d.ins;
    if(d.exc){
      S.rob.shift();d.st='EXC';d.cAt=c;mark(d,c,'!');S.st.exc++;
      if(d.pd!=null){give(S,d.pd);S.pw[d.pd]=null}
      const k=squash(S,()=>true,c,{id:d.id,why:'exception'}),h=S.P.labels.handler;
      S.pc=h!=null?h:S.P.prog.length;S.excNow={d,k,h};S.act.add('exc');
      break;
    }
    S.rob.shift();n++;
    if(cfg.ras){if(I.t==='C'){if(S.rasC.length>=cfg.ras)S.rasC.shift();S.rasC.push(I.pc+1)}else if(I.t==='RT')S.rasC.pop()}
    if(I.t==='S'){S.mem[d.addr]=d.sval;S.touch[d.addr]={k:'w',id:d.id,c,val:d.sval};const r=storeLine(S,d.addr,c);S.cacheEv.push({k:'store',id:d.id,addr:d.addr,val:d.sval,set:r.set,way:r.way,op:I.op});S.memEv.push(`#${d.id} ${I.op} wrote ${fv(d.sval)} to ${hex(d.addr)} as it committed: into the L1 data cache (set ${r.set}, way ${r.way}${r.hit?'':', line allocated'}) and main memory`)}
    if(d.pd!=null){if(d.elim)d.val=S.prf[d.pd];S.cmap[I.rd]=d.pd;S.cBy[I.rd]=d;S.rc[d.pd]=(S.rc[d.pd]||0)+1;d.freed=d.old!=null&&rel(S,d.old)}
    d.st='C';d.cAt=c;mark(d,c,'C');S.st.commit++;S.cm.push(d);S.act.add(I.t==='S'?'store':'commit');
  }
  S.free.sort((a,b)=>a-b);S.ffree.sort((a,b)=>a-b);
  if(S.excNow){const{d,k,h}=S.excNow;sn.com=`#${d.id} ${d.ins.op} raised an exception (${d.exc}) as it reached the head of the reorder buffer. It and the ${k} younger instructions are thrown away, so the registers hold exactly the values from before it. `+(h!=null?`Fetch jumps to the handler at ${hex(h*4)}.`:'There is no "handler:" label, so the program stops.')}
  else sn.com=S.cm.length?`Retired ${S.cm.map(d=>`#${d.id} ${d.ins.op}`+(d.pd!=null?` (${VR(d.ins.rd,d.val)}${d.elim?(d.zero?', set to 0 by pointing at p0':`, sharing ${PN(d.pd)}`):''}${d.freed?`, frees ${PN(d.old)}`:d.old===0&&d.pd!==0?'; p0 stays, as x0’s register':d.old!==d.pd?`; ${PN(d.old)} is still used by another register`:''})`:'')).join(', ')} in program order. ${S.cm.length>1?'These results are':'This result is'} now permanent.${comWhy(S)}`:S.rob.length?`Waiting: the oldest instruction, #${S.rob[0].id} ${S.rob[0].ins.op}, hasn't finished, and nothing may retire ahead of it.`:'Nothing in flight.';
  // 7 write back: results go on the common data bus into the physical register file
  const wbT=[],fin=[];for(const u of S.units)for(const d of u.ops)if(d.doneAt===c)fin.push(d);
  fin.sort((a,b)=>a.id-b.id);
  for(const d of fin){
    if(d.st==='X')continue;
    const u=S.units.find(u=>u.ops.includes(d));u.ops.splice(u.ops.indexOf(d),1);
    d.st='WB';d.wbAt=c;mark(d,c,'W');S.act.add('cdb');S.act.add('cdb:'+grp(d.ins));
    const I=d.ins;
    if(d.pd!=null)S.prf[d.pd]=d.val;
    if(I.t==='S'&&!d.exc&&S.cfg.spec){
      const ld=S.rob.find(e=>e.id>d.id&&e.ins.t==='L'&&e.addr===d.addr&&e.issueAt!=null&&e.fromSt<d.id&&e.st!=='X');
      if(ld){S.st.replay++;S.ldWait[ld.ins.pc]=1;S.act.add('mis');S.act.add('replay');
        const k=squash(S,e=>e.id>=ld.id,c,{id:d.id,why:'memory order'});const keep=[...S.rob].reverse().find(e=>e.rasAfter);if(S.cfg.ras)S.ras=keep?[...keep.rasAfter]:[...S.rasC];
        S.pc=ld.ins.pc;S.redir={by:d.id,to:ld.ins.pc,k,replay:ld.id};
        wbT.push(`#${d.id} sw now knows its address, ${hex(d.addr)}, but the younger load #${ld.id} already read ${hex(d.addr)} before this store, so it got the old value. #${ld.id} and the ${k-1} instruction${k===2?'':'s'} after it are thrown away and fetched again (a replay). From now on this load waits for older stores`);continue}}
    if(d.exc){wbT.push(`#${d.id} ${I.op} hit a problem (${d.exc}). It is only marked for now; the exception is taken when it reaches commit`);continue}
    wbT.push(`#${d.id} `+(d.pd!=null?`${VR(I.rd,d.val)} into ${PN(d.pd)}`:I.t==='RT'?`ret back to ${hex(d.next*4)}, `+(d.next===d.predNext?`guessed right${d.rasSrc==='ras'?' by the return address stack':''}`:d.rasSrc==='btb'?`guessed wrong: fetch used where this ret went last time, ${hex(d.predNext*4)}, but this time it was called from somewhere else`:d.rasSrc==='ras'?`guessed wrong: the return address stack said ${hex(d.predNext*4)}`:`which fetch could not guess`):I.t==='B'?`${I.op} ${d.taken?'taken':'not taken'}${d.next!==d.predNext?(d.btbMiss?', guessed wrong: it was not in the branch target buffer, so fetch did not know it was a branch and carried straight on':', guessed wrong'):', guessed right'}${d.taken&&S.btbNew.length?'; it is added to the branch target buffer':''}`:`${I.op} finished`));
    if(isCtl(I)){S.act.add('br');
      if(I.t==='RT'){S.st.ret++;S.lastT[I.pc]=d.next;btbPut(S,I,d.next);if(d.next!==d.predNext)S.st.retMis++}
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
  const ren=[];let stall='';S.renStall='';
  while(S.dl.length&&ren.length<cfg.w){
    const d=S.dl[0],g=grp(d.ins),ce=elimOf(d.ins),cp=ce!=null;
    // a load or store also needs a free entry in the load or store queue, which it keeps until it commits
    const qk=d.ins.t==='L'||d.ins.t==='S'?d.ins.t:null,qn=qk&&S.rob.filter(e=>e.ins.t===qk).length,qmax=cfg.lsq||Infinity;let why='';
    if(S.rob.length>=cfg.rob){stall=`The reorder buffer is full (${cfg.rob} entries); it waits for the oldest instruction to commit.`;why='reorder buffer full'}
    else if(!d.early&&!cp&&S.iq.filter(e=>grp(e.ins)===g).length>=cfg.iq){stall=`The ${GN[g]} reservation stations are all taken (${cfg.iq}).`;why=GN[g]+' stations full'}
    else if(qk&&qn>=qmax){const nm=qk==='L'?'load':'store';stall=`The ${nm} queue is full (${qmax} entries): every ${nm} keeps its entry until it commits, so this one waits for the oldest ${nm} to commit.`;why=nm+' queue full'}
    else if(hasDest(d.ins)&&!cp&&!freeOf(S,d.ins.rd).length){stall=isF(d.ins.rd)?`No free FP physical registers: all ${cfg.fprf||32} are in use until an older instruction commits and frees one.`:`No free physical registers: all ${cfg.prf} are in use until an older instruction commits and frees one.`;why=isF(d.ins.rd)?'no free FP registers':'no free registers'}
    if(stall){d.wait=stall;S.renStall=why;break}
    S.dl.shift();
    d.src=SRC[d.ins.t].map(f=>{const r=d.ins[f];if(!r)return{r,p:0,val:0,tag:null};const p=S.map[r],pr=S.pw[p];return pr&&(pr.st==='IQ'||pr.st==='EX')?{r,p,val:0,tag:pr,from:pr.id}:{r,p,val:S.prf[p],tag:null,from:pr?.id}});
    d.deps=[...new Set(d.src.map(s=>s.from).filter(Boolean))];
    if(hasDest(d.ins)){const r=d.ins.rd;d.oldW=S.pw[S.map[r]]||null;d.oldBy=[...S.rob].reverse().find(e=>e.ins.rd===r&&e.pd!=null)||S.cBy[r]||null}
    if(cp){d.old=S.map[d.ins.rd];d.pd=S.map[ce];d.elim=1;d.esrc=ce;d.zero=ce===0;S.map[d.ins.rd]=d.pd;if(d.zero){d.src=[];d.deps=[];S.st.zero=(S.st.zero||0)+1}else S.st.elim=(S.st.elim||0)+1}
    else if(hasDest(d.ins)){d.old=S.map[d.ins.rd];d.pd=freeOf(S,d.ins.rd).shift();S.map[d.ins.rd]=d.pd;S.pw[d.pd]=d}
    d.wait='';d.rC=c;S.rob.push(d);mark(d,c,'R');ren.push(d);
    if(d.early||cp){d.st='WB';d.wbAt=c;continue}
    d.st='IQ';S.iq.push(d);
    S.act.add('op:'+g);if(d.src.some(s=>s.r&&!s.tag))S.act.add('opnd:'+g);
  }
  const rn=ren.filter(d=>!d.elim),el=ren.filter(d=>d.elim);
  sn.ren=ren.length?(rn.length?`Renamed ${rn.map(d=>`#${d.id} ${d.ins.op}`+(d.pd!=null?` (${RN(d.ins.rd)} → ${PN(d.pd)})`:'')).join(', ')}: ${rn.length>1?'each gets':'it gets'} a reorder buffer slot${rn.some(d=>d.pd!=null)?' and a free physical register for its result':''}, then goes to a reservation station.`:'')+el.map(d=>`${rn.length?' ':''}`+(d.zero?`#${d.id} ${d.ins.op} always gives 0, whatever is in its registers (a zero idiom): ${RN(d.ins.rd)} now points at p0, the register behind x0, which always holds 0. It doesn’t wait for any input and needs no station and no execution. It is finished already.`:`#${d.id} ${d.ins.op} is a copy of ${RN(d.esrc)} (move elimination): ${RN(d.ins.rd)} now points at ${PN(d.pd)}, the register ${RN(d.esrc)} already uses, so it needs no new register, no station and no execution. It is finished already.`)).join('')+(stall?` Then stalled: ${stall}`:''):stall?`Stalled. ${stall}`:'Nothing to rename.';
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
      let known=true,t=false,pn=I.pc+1;
      if(isCtl(I)){S.st.btbLook++;known=btbHas(S,I.pc);if(known)S.st.btbHit++;else d.btbMiss=1;if(cfg.btb)S.btbHot.push(I.pc%cfg.btb)}
      if(known){
        if(I.t==='J'||I.t==='C'){t=true;pn=I.target;if(I.t==='C')rasPush(S,I.pc+1,d)}
        else if(I.t==='B'){t=cfg.bp==='t'||(cfg.bp==='2bit'&&S.pred[I.pc&15]>=2);if(t)pn=I.target}
        else if(I.t==='RT'){const g=retGuess(S,I,d);if(g){t=true;pn=g.to;d.rasSrc=g.src}else d.rasSrc='none'}
      }
      d.predT=t;d.predNext=pn;S.pc=pn;if(cfg.ras)d.rasAfter=[...S.ras];
      S.fl.push(d);mark(d,c,'F');got.push(d);
      // the fetch group is read as a whole; the slots behind a taken jump or branch are dropped at once
      if(t){for(let j=k+1,p=I.pc+1;j<cfg.w&&p<S.P.prog.length;j++,p++)S.fdrop.push(S.P.prog[p]);S.fdropWhy=lbWhy(I);S.st.fdrop=(S.st.fdrop||0)+S.fdrop.length;break}
    }
    S.fPc0=pc0;S.fGot=got;
    if(got.length){S.act.add('fetch');S.st.ifetch=(S.st.ifetch||0)+1;const lb=got.at(-1),br=got.find(d=>d.ins.t==='B');if(br)S.predPc=br.ins.pc;
      sn.fetch=fetchNote(S,got,pc0,cfg)}
    else sn.fetch='Nothing left to fetch.';
  }else sn.fetch='Stalled: decode still holds older instructions.';
  if(S.redir)sn.fetch=(S.redir.jdec?`Decode found that #${S.redir.by} is a ${{C:'call',RT:'return'}[S.all[S.redir.by-1].ins.t]||'jump'} fetch did not know about: ${S.redir.k?`the ${S.redir.k} instruction${S.redir.k>1?'s':''} fetched after it ${S.redir.k>1?'were':'was'} thrown away, and `:''}fetch restarts at its target, ${hex(S.redir.to*4)}. `+(late?'':''):`Branch #${S.redir.by} was guessed wrong${S.redir.early?' (found out in decode)':''}: the ${S.redir.k} instructions fetched after it were thrown away, and fetch restarts at ${hex(S.redir.to*4)}. `)+(sn.fetch==='Nothing left to fetch.'?'':sn.fetch);
  if(S.excNow)sn.fetch=`Exception: the front end was flushed${S.excNow.h!=null?` and fetch restarts at the handler, ${hex(S.excNow.h*4)}. `+(sn.fetch.startsWith('Fetched')?sn.fetch:''):', and fetching stops.'}`;
  {const f=S.cache.flat().find(w=>w.v&&w.f>c);sn.mem=S.memEv.length?S.memEv.join('; ')+'.':f?`Waiting for line ${hex(f.ln<<4)} to arrive from main memory in cycle ${f.f}.`:'No memory access.'}
  if(S.pc>=S.P.prog.length&&!S.fl.length&&!S.dl.length&&!S.rob.length)S.done=true;
}
function runAll(P,cfg){const S=init(P,cfg);while(!S.done&&S.cycle<MAXC)step(S);return S}
