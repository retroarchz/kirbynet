// "Sempre Meta Knight": com o código 3203ADE0 0007 (tinta escolhida = Sapphire, todo quadro) o jogador vira o
// Meta Knight sem ter a tinta na coleção e sem passar pela Collection Room, também com o save VAZIO (apagado).
// Uso: AM=rom-original.gba node t_sempre.js   (SAVE=sandro usa o save de teste; foto em fotos-danca/sempre.png)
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
 const sv=process.env.SAVE ? new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/'+process.env.SAVE+'.json').d,'base64')) : new Uint8Array(0x10000).fill(0xFF);
 const g=await open(romMK(),sv);
 if(!process.env.SEM) console.log('código', g.s.cheats(0,['3203ADE0 0007']));
 g.run(300);
 // menu: START na abertura, A no arquivo (save vazio: cria um novo) e segue até entrar no jogo
 for(let i=0;i<12;i++){ g.press(i%3===0?K.START:K.A,4,60); }
 g.run(600);
 const px=new Uint8Array(240*160*4); g.s.video(0,px); fs.writeFileSync(path.join(FOTOS,process.env.SEM?'sempre-sem.png':'sempre.png'),png(240,160,px,2));
 console.log('tinta escolhida ADE0', g.r16(0x0203ADE0)&0xff, 'tinta do jogador AD1C[0]', g.r16(0x0203AD1C)&0xff,
   'hack marcou o sprite (MK)', g.r16(0x0203FFA0)&0xff, 'sala do Kirby', g.r16(0x02020EE0+0x60));
})().catch(e=>{ console.error(e); process.exit(1); });
