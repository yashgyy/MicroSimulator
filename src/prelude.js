{
const $=i=>document.getElementById(i);
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const hex=n=>'0x'+(n>>>0).toString(16).padStart(3,'0');
const REGS=16,HIT=2,MAXC=2000,MEMTOP=0x10000;
const LAT={alu:1,mul:3,div:8,fadd:3,fmul:4,fdiv:12,fmov:1,fcvt:2};
// x0-x15 are architectural registers 0-15; f0-f15 are 16-31. Physical registers: integer ones first, then the FP ones.
const NA=32,isF=r=>r>=REGS,RN=r=>r>=REGS?'f'+(r-REGS):'x'+r;
let NPRF=32;const PN=p=>p<NPRF?'p'+p:'fp'+(p-NPRF);
// a value as the register holds it: FP registers always show a decimal point
const fv=(v,f)=>{v=+v||0;return Number.isInteger(v)?(f?v.toFixed(1):String(v)):String(+v.toPrecision(6))},VR=(r,v)=>`${RN(r)} = ${fv(v,isF(r))}`;
const BLOCK=new Set(['div','fdiv']);
const OPS={add:['R','alu',(a,b)=>a+b|0],sub:['R','alu',(a,b)=>a-b|0],and:['R','alu',(a,b)=>a&b],or:['R','alu',(a,b)=>a|b],xor:['R','alu',(a,b)=>a^b],slt:['R','alu',(a,b)=>a<b?1:0],sll:['R','alu',(a,b)=>a<<(b&31)],mul:['R','mul',(a,b)=>Math.imul(a,b)],div:['R','div',(a,b)=>b?a/b|0:0],addi:['I','alu',(a,b)=>a+b|0],slli:['I','alu',(a,b)=>a<<(b&31)],li:['LI','alu'],mv:['MV','alu'],lw:['L','mem'],sw:['S','mem'],fadd:['R','fadd',(a,b)=>a+b,'fff'],fsub:['R','fadd',(a,b)=>a-b,'fff'],fmul:['R','fmul',(a,b)=>a*b,'fff'],fdiv:['R','fdiv',(a,b)=>a/b,'fff'],fli:['LI','fmov',null,'f'],flw:['L','mem',null,'f'],fsw:['S','mem',null,'f'],fcvt:['CV','fcvt'],beq:['B','alu',(a,b)=>a===b],bne:['B','alu',(a,b)=>a!==b],blt:['B','alu',(a,b)=>a<b],bge:['B','alu',(a,b)=>a>=b],j:['J','alu'],call:['C','alu'],ret:['RT','alu']};
const SRC={MV:['rs1'],CV:['rs1'],R:['rs1','rs2'],I:['rs1'],LI:[],L:['rs1'],S:['rs1','rs2'],B:['rs1','rs2'],J:[],C:[],RT:['rs1']};
const UNITS=[['ALU 1','alu',['alu']],['ALU 2','alu',['alu']],['Mul / div','mul',['mul','div']],['Load / store','mem',['mem']],['FP add','fp',['fadd','fmov','fcvt']],['FP mul / div','fp',['fmul','fdiv']]];
const hasDest=I=>/^(R|I|LI|L|C|CV|MV)$/.test(I.t)&&I.rd!==0;
// a copy from one integer register to another: rename does it by pointing both names at one physical register
const copyOf=I=>!I.rd||isF(I.rd)?0:I.op==='mv'?I.rs1:I.op==='addi'&&I.imm===0?I.rs1:I.op==='add'?(I.rs2===0?I.rs1:I.rs1===0?I.rs2:0):0;
// an instruction whose result is always 0, whatever its inputs: rename points rd at p0, x0's register
const isZero=I=>!!I.rd&&!isF(I.rd)&&((I.op==='xor'||I.op==='sub')&&I.rs1===I.rs2||I.op==='li'&&I.imm===0||I.op==='mv'&&!I.rs1||I.op==='addi'&&!I.rs1&&I.imm===0||(I.op==='add'||I.op==='or')&&!I.rs1&&!I.rs2||I.op==='and'&&(!I.rs1||!I.rs2));
// what rename can do without executing: copy from a register, or set to 0; null when it has to run
const elimOf=I=>isZero(I)?0:copyOf(I)||null;
// jumps that always change the pc: j, call (jump and save the return address in x1) and ret (jump to x1)
const isJmp=I=>I.t==='J'||I.t==='C'||I.t==='RT',isCtl=I=>isJmp(I)||I.t==='B';
const grp=I=>{const f=OPS[I.op][1];return f==='div'?'mul':/^f/.test(f)?'fp':f};
const GN={alu:'integer',mul:'multiply/divide',mem:'load/store',fp:'floating-point'};
