// Dança da vitória do Meta Knight: força o estado sub_0804C614 com a pose 154 (como sub_0804C410) e fotografa.
// A ROM com o hack é gerada aqui mesmo, igual ao site (AM_METAKNIGHT + amMetaKnight do game.js).
// Uso: AM=caminho/da/rom-original.gba node t_danca.js   (KIRBY=1 sem a Sapphire; POSE=n outra pose da dança)
// Fotos em teste/fotos-danca (fora do Git).
const {open,K,png}=require('./lib'); const fs=require('fs'), path=require('path');
const SITE=path.join(__dirname,'..','..','..'), FOTOS=path.join(__dirname,'fotos-danca');
const TAG=process.env.TAG||'n', POSE=+(process.env.POSE||154);
if(!process.env.AM){ console.error('falta AM=caminho da ROM original do Amazing Mirror (USA)'); process.exit(1); }
function romMK(){
 const src=fs.readFileSync(path.join(SITE,'game.js'),'utf8');
 const a=src.indexOf('const AM_METAKNIGHT'), b=src.indexOf('\n}',src.indexOf('function amMetaKnight'))+2;
 const f=new Function(src.slice(a,b)+'; return amMetaKnight;')();
 const rom=new Uint8Array(fs.readFileSync(process.env.AM));
 if(!f(rom)) throw new Error('ROM diferente da esperada (o hack não aplicou)');
 return rom;
}
(async()=>{
 fs.mkdirSync(FOTOS,{recursive:true});
 const sv=new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d,'base64'));
 const g=await open(romMK(),sv);
 g.run(300); for(let i=0;i<4;i++){ g.press(K.START,4,50); g.press(K.A,4,50); }
 if(!process.env.KIRBY) g.s.cheats(0,['3203AD1C 0007']); g.run(150);
 const KB=0x02020EE0, ram=g.s.ram(0); const px=new Uint8ClampedArray(240*160*4);
 if(process.env.REAL){
   // como o jogo entra na dança (sub_0804BD98): guarda a habilidade em unkDB, fica sem habilidade, pose 0, estado
   // sub_0804C300 (cai até o chão, espera 0x60 quadros e chama sub_0804C410 com a dança em idleTimer)
   const ab=g.r16(KB+0x102)>>8; console.log('habilidade antes', ab);
   ram.w16(KB+0xDA,(g.r16(KB+0xDA)&0xFF)|(ab<<8)); ram.w16(KB+0x102,g.r16(KB+0x102)&0xFF);   // unkDB = ability; ability = 0
   ram.w16(KB+0xD4,0); ram.w16(KB+0xD6,POSE); ram.w16(KB+4,0);
   ram.w16(KB+0x78,0xC301); ram.w16(KB+0x7A,0x0804);
   const fl=g.r32(KB+8)|0x200|0x1000000; ram.w16(KB+8,fl&0xFFFF); ram.w16(KB+10,fl>>>16);
 } else {
 ram.w16(KB+0xD4,POSE); ram.w16(KB+0x78,0xC615); ram.w16(KB+0x7A,0x0804);
 ram.w16(KB+0x8,g.r16(KB+0x8)&~2);
 }
 if(process.env.LADO) ram.w16(KB+0x8,g.r16(KB+0x8)^1);                       // LADO=1: virado para o outro lado
 let last='';
 // esconde os Kirbys ajudantes e os efeitos deles (ex.: a fumacinha de andar), só na foto
 const sozinho=()=>{ if(process.env.AJUDANTES) return;
   for(let i=1;i<4;i++){ const k=KB+0x1A8*i; ram.w16(k+8,g.r16(k+8)|0x400);
     ram.w16(k+0x40,0); ram.w16(k+0x42,0x10); }                                  // e leva para longe (x = 16 px)
   for(let i=0;i<0x80;i++){ const tt=0x030019F0+i*0x14; if(!g.r32(tt+8)) continue; const fl=g.r16(tt+0x12), off=g.r16(tt+6), e=fl&0x10?0x02000000+off*4:0x03000000+off;
     const dono=g.r32(e+0x44); if(dono>=KB+0x1A8 && dono<KB+0x1A8*4) ram.w16(e+6,g.r16(e+6)|0x400); } };
 for(let t=0;t<(+(process.env.Q||260));t++){ sozinho(); g.run(1); sozinho();
   const s=`st ${g.r32(KB+0x78).toString(16)} anim ${g.r16(KB+0xD4)} hab ${g.r16(KB+0x102)>>8} some ${g.r16(0x0203FFC0)&0xff} fl2 ${g.r16(KB+8)&2} fly ${g.r16(KB+0xD8)&0xff>>4} var ${g.r16(0x0203FF1A)&0xff} fade ${g.r16(0x0203FFC4)&0xff} bld ${g.r32(0x030024E8).toString(16)}`;
   if(s!==last){ console.log('t',t,s); last=s; }
   if(t%(+(process.env.PASSO||8))===0){ g.s.video(0,px); fs.writeFileSync(path.join(FOTOS,TAG+String(t).padStart(3,'0')+'.png'),png(240,160,px,2)); }
 }
})().catch(e=>{ console.error(e); process.exit(1); });
