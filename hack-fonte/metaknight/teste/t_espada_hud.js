// Nome da espada no HUD (mesmo esquema da Cutter): jogo novo como Meta Knight. Foto do canto do HUD com a espada, depois
// do dano do 1o Waddle Dee (a espada volta sozinha), depois do Backspace (guarda: "NORMAL") e de sacar de novo.
// Uso: AM=rom-original.gba node t_espada_hud.js   (tira em fotos-danca/hud_espada.png)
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
 const KB=0x02020EE0, px=new Uint8ClampedArray(240*160*4);
 const hab=()=>g.r8(KB+0x103), vida=()=>g.r8(KB+0x100);
 const foto=(n)=>{ g.s.video(0,px); fs.writeFileSync(path.join(FOTOS,'hud_'+n+'.png'),png(240,160,px,2)); };
 console.log('começo: habilidade', hab()); foto('1_comeco');
 const v0=vida(); let levou=-1, voltou=-1;
 for(let t=0;t<600;t++){ g.run(1, levou<0 ? K.RIGHT : 0);
   if(levou<0 && vida()<v0) levou=t;
   if(levou>=0 && voltou<0 && t>levou+2 && hab()===26) voltou=t;
   if(voltou>=0 && t>voltou+30) break; }
 console.log('dano no quadro', levou, '| espada voltou', voltou, '| habilidade', hab()); foto('2_dano');
 g.press(K.SELECT,4,0); g.run(120); console.log('Backspace (guarda): habilidade', hab()); foto('3_guardou');
 g.press(K.SELECT,4,0); g.run(120); console.log('Backspace (saca): habilidade', hab()); foto('4_sacou');
})().catch(e=>{ console.error(e); process.exit(1); });
