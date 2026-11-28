// Cena do espelho depois de pegar um pedaço (code_0801C6F8: sub_0801D618 + pedaço). Um código pequeno na memória
// (0x0203E000) vira o estado do Kirby por um quadro: chama a cena e devolve o estado de antes. Depois acompanha a
// cena até ela acabar (a tarefa sub_0801C79C some) e o jogo voltar. KIRBY=1: sem a tinta (Kirby normal).
// Uso: AM=rom-original.gba node t_cena.js
const {open,K,png}=require('./lib'); const fs=require('fs'), path=require('path');
const SITE=path.join(__dirname,'..','..','..'), FOTOS=path.join(__dirname,'fotos-danca');
function romMK(){
 const src=fs.readFileSync(path.join(SITE,'game.js'),'utf8');
 const a=src.indexOf('const AM_METAKNIGHT'), b=src.indexOf('\n}',src.indexOf('function amMetaKnight'))+2;
 const f=new Function(src.slice(a,b)+'; return amMetaKnight;')();
 const rom=new Uint8Array(fs.readFileSync(process.env.AM)); if(!process.env.ORIG && !f(rom)) throw new Error('hack não aplicou'); return rom;
}
(async()=>{
 fs.mkdirSync(FOTOS,{recursive:true});
 const sv=new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d,'base64'));
 const g=await open(romMK(),sv);
 g.run(300); for(let i=0;i<4;i++){ g.press(K.START,4,50); g.press(K.A,4,50); }
 if(!process.env.KIRBY) g.s.cheats(0,['3203AD1C 0007']); g.run(150);
 const KB=0x02020EE0, ram=g.s.ram(0), STUB=0x0203E000, px=new Uint8ClampedArray(240*160*4);
 const st=g.r32(KB+0x78);
 // push {lr}; ldr r1,=st; str r1,[r0,#0x78]; ldr r1,=0x0801D619+2*pedaço... ; bl -> bx r1; pop {pc}
 const alvo=0x0801D618+12*(+(process.env.PEDACO||0))+1;
 const hw=[0xB500, 0x4904, 0x6781, 0x4904, 0xF000, 0xF802, 0xBD00, 0x0000, 0x4708, 0x0000];
 // 0: push{lr} 2: ldr r1,[pc,#12]->+0x14 4: str r1,[r0,#0x78] 6: ldr r1,[pc,#12]->+0x18 8,10: bl +0x10 12: pop{pc} 14: nop 16: bx r1 18: nop
 const code=new Uint8Array(0x1C); const dv=new DataView(code.buffer);
 hw.forEach((h,i)=>dv.setUint16(2*i,h,true)); dv.setUint32(0x14,st,true); dv.setUint32(0x18,alvo,true);
 for(let i=0;i<code.length;i+=2) ram.w16(STUB+i,dv.getUint16(i,true));
 ram.w16(KB+0x78,(STUB|1)&0xFFFF); ram.w16(KB+0x7A,STUB>>>16);
 let last='', cena=0, fim=-1;
 for(let t=0;t<+(process.env.Q||900);t++){ g.run(1);
   let tem=0; for(let i=0;i<0x80;i++){ const tt=0x030019F0+i*0x14; if(g.r32(tt+8)===0x0801C79D) tem=1; }
   if(tem) cena++; else if(cena && fim<0) fim=t;
   const s=`cena ${tem} st ${g.r32(KB+0x78).toString(16)} anim ${g.r16(KB+0xD4)} sala ${g.r16(KB+0x60).toString(16)} hab ${g.r16(KB+0x102)>>8}`;
   if(s!==last){ console.log('t',t,s); last=s; }
   if(t%100===0){ g.s.video(0,px); fs.writeFileSync(path.join(FOTOS,(process.env.KIRBY?'cenaK':'cena')+String(t).padStart(3,'0')+'.png'),png(240,160,px,2)); }
 }
 console.log('quadros com a cena', cena, 'acabou em', fim);
})().catch(e=>{ console.error(e); process.exit(1); });
