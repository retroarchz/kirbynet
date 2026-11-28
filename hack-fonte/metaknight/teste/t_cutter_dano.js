// Cutter da tecla 1 NÃO sai com dano: jogo novo (sem save), Meta Knight, tecla 1, anda para a direita até o primeiro
// Waddle Dee acertar. A Cutter cai (o jogo tira no dano) e tem que voltar sozinha; depois o Backspace desliga e a
// espada (26) volta. Uso: AM=rom-original.gba node t_cutter_dano.js   (fotos em fotos-danca/dano*.png)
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
 const g=await open(romMK());
 g.run(300); for(let i=0;i<4;i++){ g.press(K.START,4,50); g.press(K.A,4,50); }
 g.s.cheats(0,['3203AD1C 0007']); g.run(180);
 const KB=0x02020EE0, ram=g.s.ram(0), px=new Uint8ClampedArray(240*160*4);
 const hab=()=>g.r8(KB+0x103), vida=()=>g.r8(KB+0x100), foto=(n)=>{ g.s.video(0,px); fs.writeFileSync(path.join(FOTOS,'dano'+n+'.png'),png(240,160,px,2)); };
 for(let t=0;t<5;t++){ ram.w8(0x0203FFD0,1); g.run(1); } ram.w8(0x0203FFD0,0); g.run(20);
 console.log('tecla 1: habilidade', hab(), 'vida', vida());
 const v0=vida(); let levou=-1, caiu=-1, voltou=-1;
 for(let t=0;t<600;t++){
   g.run(1, levou<0 ? K.RIGHT : 0);
   if(levou<0 && vida()<v0){ levou=t; foto('_acertou'); }
   if(levou>=0 && caiu<0 && hab()!==6) caiu=t;
   if(caiu>=0 && voltou<0 && hab()===6){ voltou=t; }
   if(voltou>=0 && t>voltou+30) break;
 }
 foto('_depois');
 console.log('levou dano no quadro', levou, '| Cutter caiu', caiu, '| voltou', voltou, '| agora habilidade', hab(), 'vida', vida());
 g.press(K.SELECT,4,0); g.run(90);
 console.log('Backspace: habilidade', hab(), '(26 = espada)');
 process.exitCode = levou>=0 && hab()===26 && (caiu<0 || voltou>=0) ? 0 : 1;
 console.log(process.exitCode ? 'FALHOU' : 'OK');
})().catch(e=>{ console.error(e); process.exit(1); });
