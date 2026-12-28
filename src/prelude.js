{
const $=i=>document.getElementById(i);
const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const hex=n=>'0x'+(n>>>0).toString(16).padStart(3,'0');
const REGS=16,HIT=2,MAXC=2000,MEMTOP=0x10000;
const LAT={alu:1,mul:3,div:8};
const OPS={add:['R','alu',(a,b)=>a+b|0],sub:['R','alu',(a,b)=>a-b|0],and:['R','alu',(a,b)=>a&b],or:['R','alu',(a,b)=>a|b],xor:['R','alu',(a,b)=>a^b],slt:['R','alu',(a,b)=>a<b?1:0],sll:['R','alu',(a,b)=>a<<(b&31)],mul:['R','mul',(a,b)=>Math.imul(a,b)],div:['R','div',(a,b)=>b?a/b|0:0],addi:['I','alu',(a,b)=>a+b|0],slli:['I','alu',(a,b)=>a<<(b&31)],li:['LI','alu'],lw:['L','mem'],sw:['S','mem'],beq:['B','alu',(a,b)=>a===b],bne:['B','alu',(a,b)=>a!==b],blt:['B','alu',(a,b)=>a<b],bge:['B','alu',(a,b)=>a>=b],j:['J','alu'],call:['C','alu'],ret:['RT','alu']};
const SRC={R:['rs1','rs2'],I:['rs1'],LI:[],L:['rs1'],S:['rs1','rs2'],B:['rs1','rs2'],J:[],C:[],RT:['rs1']};
const UNITS=[['ALU 1','alu'],['ALU 2','alu'],['Mul / div','mul'],['Load / store','mem']];
const hasDest=I=>/^(R|I|LI|L|C)$/.test(I.t)&&I.rd!==0;
// jumps that always change the pc: j, call (jump and save the return address in x1) and ret (jump to x1)
const isJmp=I=>I.t==='J'||I.t==='C'||I.t==='RT',isCtl=I=>isJmp(I)||I.t==='B';
const grp=I=>{const f=OPS[I.op][1];return f==='div'?'mul':f};
const GN={alu:'integer',mul:'multiply/divide',mem:'load/store'};
