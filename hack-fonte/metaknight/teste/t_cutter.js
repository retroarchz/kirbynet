// Tecla 1 = Cutter no Meta Knight: o worker escreve 1 em 0x0203FFD0 + jogador enquanto a tecla está apertada.
// Confere: ganha a habilidade 6, o bumerangue (B) sai azul (paleta da fileira 4 = a do jogador 0), Backspace (SELECT)
// tira a Cutter sem estrela e a espada (26) volta. KIRBY=1: sem a tinta (a tecla 1 não faz nada, Cutter amarela).
// Uso: AM=rom-original.gba node t_cutter.js   (fotos em fotos-danca/cutter*.png)
const {open,K,png}=require('./lib'); const fs=require('fs'), path=require('path');
const SITE=path.join(__dirname,'..','..','..'), FOTOS=path.join(__dirname,'fotos-danca');
function romMK(){
 const src=fs.readFileSync(path.join(SITE,'game.js'),'utf8');
 const a=src.indexOf('const AM_METAKNIGHT'), b=src.indexOf('\n}',src.indexOf('function amMetaKnight'))+2;
 const f=new Function(src.slice(a,b)+'; return amMetaKnight;')();
 const rom=new Uint8Array(fs.readFileSync(process.env.AM)); if(!f(rom)) throw new Error('hack não aplicou'); return rom;
}
(async()=>{
 fs.mkdirSync(FOTOS,{recursive:true});
 const sv=new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d,'base64'));
 const g=await open(romMK(),sv);
 g.run(300); for(let i=0;i<4;i++){ g.press(K.START,4,50); g.press(K.A,4,50); }
 if(!process.env.KIRBY) g.s.cheats(0,['3203AD1C 0007']); g.run(150);
 const KB=0x02020EE0, ram=g.s.ram(0), px=new Uint8ClampedArray(240*160*4), TAG=process.env.KIRBY?'cutterK':'cutter';
 const hab=()=>g.r16(KB+0x102)>>8, foto=(n)=>{ g.s.video(0,px); fs.writeFileSync(path.join(FOTOS,TAG+n+'.png'),png(240,160,px,2)); };
 const tarefas=()=>{ let n=0; for(let i=0;i<0x80;i++) if(g.r32(0x030019F0+i*0x14+8)) n++; return n; };
 console.log('antes: habilidade', hab());
 // tecla 1 apertada por 5 quadros (como o worker: o byte do jogador 0)
 for(let t=0;t<5;t++){ ram.w8(0x0203FFD0,1); g.run(1); } ram.w8(0x0203FFD0,0); g.run(30);
 console.log('depois da tecla 1: habilidade', hab(), '(6 = Cutter)');
 // joga o bumerangue (B) e fotografa ele voando
 g.press(K.B,4,0); for(let t=0;t<16;t++){ g.run(1); if(t===6||t===12) foto('_b'+t); }
 g.run(60);
 const antes=tarefas();
 g.press(K.SELECT,4,0); g.run(3); const depoisSel=tarefas();
 console.log('SELECT: habilidade logo depois', hab(), '| tarefas antes', antes, 'depois', depoisSel, '(estrela = +1 ou +2)');
 g.run(60); console.log('1 s depois do SELECT: habilidade', hab(), '(26 = espada de volta)'); foto('_fim');
 g.run(180); foto('_fim3s');
})().catch(e=>{ console.error(e); process.exit(1); });
