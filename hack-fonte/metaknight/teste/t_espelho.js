// Pronto "Collection Room completa" (amCollectionRoom do game.js) NÃO pode completar o espelho: num save sem nenhum
// pedaço, depois do pronto o jogo tem que ter 0 pedaços (gTreasures.shardField 0x02038970) e as tintas todas
// (sprayPaintField 0x02038974). Uso: AM=rom-original.gba node t_espelho.js
const {open,K}=require('./lib'); const fs=require('fs'), path=require('path');
const SITE=path.join(__dirname,'..','..','..');
const src=fs.readFileSync(path.join(SITE,'game.js'),'utf8');
const amCollectionRoom=new Function(src.slice(src.indexOf('function amCollectionRoom'), src.indexOf('const CheatPresets'))+'; return amCollectionRoom;')();
// zera as palavras 0..1 (+0x30E, espelho) nas cópias válidas do save, acertando as somas de conferência
function semEspelho(save){
  const dv=new DataView(save.buffer); let n=0;
  for(let base=0; base+0x320<=save.length; base+=4){
    const c1=dv.getUint16(base+0x18,true);
    if(dv.getUint16(base+0x1A,true)!==(~c1&0xFFFF) || dv.getUint16(base+0x1C,true)!==(-c1&0xFFFF)) continue;
    let d=0; for(let i=0;i<2;i++){ const at=base+0x30E+2*i; d-=dv.getUint16(at,true); dv.setUint16(at,0,true); }
    const s=(c1+d)&0xFFFF; dv.setUint16(base+0x18,s,true); dv.setUint16(base+0x1A,~s&0xFFFF,true); dv.setUint16(base+0x1C,-s&0xFFFF,true); n++;
  }
  return n;
}
(async()=>{
 const sv=new Uint8Array(Buffer.from(require('C:/Users/Sandro/Downloads/saves-kirby-teste/sandro.json').d,'base64'));
 console.log('cópias sem espelho', semEspelho(sv), '| pronto mudou', amCollectionRoom(sv), 'cópias');
 const g=await open(new Uint8Array(fs.readFileSync(process.env.AM)),sv);
 g.run(300); for(let i=0;i<4;i++){ g.press(K.START,4,50); g.press(K.A,4,50); } g.run(200);
 const esp=g.r32(0x02038970), tin=g.r32(0x02038974);
 console.log('pedaços do espelho', esp.toString(16), '(', [...Array(8)].filter((_,i)=>esp>>i&1).length, 'de 8 )', '| tintas', tin.toString(16));
 process.exitCode = (esp & 0xFF) === 0 && (tin & 0xFF) === 0xFF ? 0 : 1;
 console.log(process.exitCode ? 'FALHOU' : 'OK: espelho vazio e tintas liberadas');
})().catch(e=>{ console.error(e); process.exit(1); });
