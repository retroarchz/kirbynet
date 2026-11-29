// Kirby & The Amazing Mirror em sala: "mundos separados" (como o coop do Pokémon). Depois que todos entram na fase
// pelo menu de sempre (sala com rollback), cada aparelho passa a seguir só o próprio GBA e nunca espera ninguém:
//  - a função do cabo do jogo (MultiSioMain) é trocada por código nosso (hack-fonte/kirbycoop/cabo.py): o pacote de
//    botões de cada amigo é MONTADO aqui com as teclas dele, sem fio e sem espera;
//  - fantasma (fantasma.py): na minha tela o Kirby do amigo e os golpes dele não batem em nada;
//  - espelho: cada um manda o retrato do próprio Kirby (0x1A8 bytes) por quadro, com as teclas que o jogo dele aplica
//    no PRÓXIMO quadro (5 quadros depois de apertar). Quem recebe aplica um retrato novo por quadro, em ordem (fila
//    curta), e o próprio jogo refaz o passo do dono: estrela cuspida, etc. nascem sozinhas, uma vez;
//  - inimigos: quem acerta é quem manda. Vida que caiu por golpe meu vira aviso {molde, vida, quem, engolido}; quem
//    recebe escreve a vida, ou derrota com um "golpe falso" do jogo, ou puxa o engolido até a boca, ou apaga a comida.
// Tudo testado no simulador: hack-fonte/kirbycoop/teste/inimigo.js e modulo.js. Anotações: RETOMAR-KIRBY-COOP.md.
(function (root) {
  "use strict";
  const D = 0x020382D0, RECV = 0x03002490, BLK = 0x14, SIOFLAGS = 0x03002554, MULTI = 0x03002558;
  const KIRBYS = 0x02020EE0, KSZ = 0x1A8, TASKS = 0x030019F0;
  const MUDO = 30, LAG = 5, MAXFILA = 2, ESTRELA = 0x080725E0, ESTRELA_MAIN = 0x080728B1;
  // Kirbys do computador (ids gNumHumanPlayers..gNumKirbys-1) são do P1: o aparelho dele manda o Kirby e o "cérebro"
  // (gUnk_02038590[id], 0xF4 bytes: estado da IA que decide os botões dele); os outros copiam os dois
  const NKIRBYS = 0x0203AD44, IA = 0x02038590, IASZ = 0xF4;
  const ia = (i) => IA + i * IASZ;
  // chefes e mini-chefes (tipos 0x38-0x52) também são do P1: ele manda o objeto inteiro (0xB4 bytes) a cada quadro
  const AGARRADO = 0x0804E60D;   // estado do Kirby preso por um inimigo (sub_0804E60C)
  const OSZ = 0xB4, eChefe = (tipo) => tipo >= 0x38 && tipo <= 0x52;
  const PORTA = new Set([0x08055C15, 0x08055D9D]);   // estados do Kirby entrando numa porta (sub_08055C14, sub_08055D9C)
  // gerado por hack-fonte/kirbycoop/embute.py a partir de cabo.json e fantasma.json (não editar à mão)
  const P = /*PATCHES*/{"golpes":33813504,"caixa":33814656,"bandeiras":33814720,"max":8,"chamadas":33814736,"maxch":4,"patches":[[16253440,[240,181,30,72,30,73,1,128,30,76,37,120,8,45,0,217,8,37,0,32,32,112,0,38,174,66,20,210,176,0,0,25,71,104,0,47,13,208,56,120,1,40,10,209,0,32,128,33,120,82,240,1,20,73,64,24,248,102,56,28,19,75,0,240,27,248,1,54,232,231,18,76,37,120,4,45,0,217,4,37,0,32,32,112,0,38,174,66,9,210,240,0,0,25,67,104,128,104,0,43,1,208,0,240,7,248,1,54,243,231,9,72,0,104,240,188,2,188,8,71,24,71,192,70,52,1,0,4,0,128,0,0,128,248,3,2,0,244,3,2,229,177,9,8,208,248,3,2,192,248,3,2]],[1405704,[0,75,24,71,1,2,248,8]]],"fantasma":[[16252928,[0,40,43,208,1,120,0,41,20,208,130,33,65,92,163,41,36,208,164,41,34,208,3,34,0,111,0,40,30,208,1,14,2,41,27,211,3,41,25,216,1,120,0,41,2,208,1,58,242,209,19,224,86,33,65,92,138,0,9,75,210,24,18,104,0,42,9,219,7,74,18,120,145,66,7,208,0,42,3,209,5,74,18,120,145,66,1,210,1,32,112,71,0,32,112,71,0,249,3,2,60,173,3,2,48,173,3,2,30,181,12,28,255,247,198,255,0,40,2,209,32,28,255,247,193,255,30,188,8,188,24,71,8,188,7,181,255,247,240,255,0,40,7,188,156,70,8,188,158,70,99,70,1,208,0,32,112,71,240,181,7,28,13,28,174,104,128,33,137,0,1,180,1,72,132,70,1,188,96,71,241,100,3,8,8,188,7,181,255,247,214,255,0,40,7,188,156,70,8,188,158,70,99,70,1,208,0,32,112,71,240,181,79,70,70,70,192,180,7,28,13,28,1,180,1,72,132,70,1,188,96,71,213,101,3,8,8,188,7,181,255,247,188,255,0,40,7,188,156,70,8,188,158,70,99,70,1,208,0,32,112,71,240,181,71,70,128,180,4,28,15,28,32,120,1,180,1,72,132,70,1,188,96,71,169,105,3,8]],[222436,[8,180,1,75,24,71,192,70,133,0,248,8]],[222664,[8,180,1,75,24,71,192,70,185,0,248,8]],[223644,[8,180,1,75,24,71,192,70,237,0,248,8]]],"entra":{"remoto":33814784,"leva":150471785,"bloco":33814816,"quebra":150471813,"blocoq":33814880,"patches":[[16253952,[1,37,33,28,86,49,9,120,136,0,10,74,128,24,3,104,0,43,11,219,0,41,2,209,7,72,3,136,8,224,244,32,72,67,6,74,128,24,158,48,3,136,1,224,27,4,27,12,3,72,0,71,0,249,3,2,144,46,0,3,144,133,3,2,195,243,3,8,7,181,6,75,0,240,9,248,7,188,8,188,158,70,240,181,79,70,70,70,192,180,2,75,24,71,24,71,1,2,248,8,157,38,21,8,16,181,195,104,130,104,65,104,0,104,3,76,0,240,3,248,16,188,1,188,0,71,32,71,245,189,5,8,240,181,4,104,69,104,24,78,24,72,1,136,9,9,105,67,9,25,23,72,2,120,23,72,66,67,23,72,18,24,87,92,22,72,1,104,22,75,8,14,8,40,26,209,8,120,1,40,23,211,2,40,21,216,72,120,184,66,12,209,136,120,160,66,9,209,200,120,168,66,6,209,0,32,0,34,0,35,13,76,255,247,211,255,5,224,136,136,0,40,2,208,9,24,1,59,225,209,240,188,1,188,0,71,48,53,2,2,236,53,2,2,142,59,2,2,32,8,0,0,208,78,2,2,16,55,2,2,88,2,0,0,9,20,0,8]],[258976,[0,72,0,71,1,4,248,8]],[1386132,[0,75,24,71,69,4,248,8]]]}}/*FIM*/;

  const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, (v >>> 16) & 0xFFFF); };
  const s32 = (m, a) => m.r32(a) | 0;
  const kirby = (i) => KIRBYS + i * KSZ;

  // é o Amazing Mirror (USA)? (código do jogo no cabeçalho)
  function supports(rom) {
    return !!rom && rom.length > 0xB0 && String.fromCharCode(...rom.subarray(0xAC, 0xB0)) === "B8KE" && !!P;
  }
  // todos já estão jogando a fase no multiplayer há 2 s (no menu o jogo usa outra conversa pelo cabo)
  function naFase(m) {
    return !!m && m.r8(MULTI) === 1 && (m.r16(D + 4) & 8) !== 0 && m.r16(KIRBYS + 0x60) !== 0 && m.r32(D) >= 120 && m.r32(D) < 0x1000000;
  }
  // pacote de botões do jogo para um amigo: 8 vezes as mesmas teclas (10 bits) e o nº do quadro deste aparelho
  function pacote(K, quadro, u6) {
    const k = K & 0x3FF, hw = [(k | (k << 12)) & 0xFFFF, (k >> 4 | (k << 8)) & 0xFFFF, (k >> 8 | (k << 4)) & 0xFFFF];
    return [0x20 | (u6 << 8), hw[0], hw[1], hw[2], hw[0], hw[1], hw[2], 0, quadro & 0xFFFF, quadro >>> 16];
  }
  // objetos vivos (inimigos, comida, itens): struct -> { tpl (molde na ROM: igual em todos), vida, bandeiras, tipo }
  function objs(m) {
    const o = new Map();
    for (let i = 0; i < 0x80; i++) {
      const t = TASKS + i * 0x14, f = m.r32(t + 8);
      if (f < 0x08000000 || f >= 0x0A000000) continue;
      const fl = m.r16(t + 0x12), off = m.r16(t + 6), s = fl & 0x10 ? 0x02000000 + off * 4 : 0x03000000 + off;
      if (m.r8(s) !== 1) continue;
      const tpl = m.r32(s + 0xB0);
      if (tpl >= 0x08000000 && tpl < 0x0A000000) o.set(s, { tpl, hp: (m.r16(s + 0x80) << 16) >> 16, fl: m.r32(s + 8), tipo: m.r8(s + 0x82) });
    }
    return o;
  }
  // estrelas de habilidade soltas por um Kirby (tipo 0xA3/0xA4): struct -> id de quem soltou
  function estrelasHab(m) {
    const o = new Map();
    for (let i = 0; i < 0x80; i++) {
      const t = TASKS + i * 0x14, f = m.r32(t + 8);
      if (f < 0x08000000 || f >= 0x0A000000) continue;
      const fl = m.r16(t + 0x12), off = m.r16(t + 6), s = fl & 0x10 ? 0x02000000 + off * 4 : 0x03000000 + off;
      if (m.r8(s) !== 1) continue;
      const ty = m.r8(s + 0x82);
      if ((ty === 0xA3 || ty === 0xA4) && !(m.r32(s + 8) & 0x1000)) o.set(s, m.r8(s + 0x56));
    }
    return o;
  }
  function temEstrela(m, kb) {
    for (let i = 0; i < 0x80; i++) {
      const t = TASKS + i * 0x14;
      if (m.r32(t + 8) !== ESTRELA_MAIN) continue;
      const fl = m.r16(t + 0x12), off = m.r16(t + 6), s = fl & 0x10 ? 0x02000000 + off * 4 : 0x03000000 + off;
      if (m.r32(s + 0x70) === kb) return true;
    }
    return false;
  }
  // o Kirby do amigo recebe o retrato do dono, menos o que é só deste aparelho (ponteiros, tarefa, desenho na VRAM)
  function espelho(m, kb, b) {
    const cp = (a, z) => { for (let j = a; j < z; j++) m.w8(kb + j, b[j]); };
    cp(0x04, 0x10); cp(0x38, 0x6C); cp(0x78, 0x7C); cp(0xD0, 0xE8); cp(0xEC, 0x1A8);
    // o desenho principal (+0x10) NÃO: o jogo daqui o refaz a cada quadro e, com o amigo fora da tela, o usa como a
    // seta que aponta para ele; copiado do dono (onde ele está na tela) a seta saía em pedaços
    for (const sp of [0x7C, 0xA4]) { cp(sp + 8, sp + 0x10); cp(sp + 0x1A, sp + 0x1B); }
  }

  // mensagens: 0 = retrato {seq, teclas do próximo quadro, Kirby}; 1 = aviso de inimigo
  // +0x6C do Kirby: quem está mexendo com ele (ex. o inimigo que o agarrou, sub_0804E60C). O ponteiro é deste aparelho;
  // vai como [1, endereço] se for um Kirby (igual em todos), [2, molde] se for um objeto, [3, 0] se não dá para achar
  function ref6C(m, kb) {
    const p = m.r32(kb + 0x6C);
    if (!p) return [0, 0];
    if (p >= KIRBYS && p < KIRBYS + 4 * KSZ) return [1, p];
    if (p >= 0x02000000 && p < 0x04000000 && m.r8(p) === 1) { const tpl = m.r32(p + 0xB0); if (tpl >= 0x08000000 && tpl < 0x0A000000) return [2, tpl]; }
    return [3, 0];
  }
  // aponta o +0x6C para o equivalente daqui (sem equivalente: 0, e o jogo solta o Kirby em vez de ler lixo e travar)
  function poe6C(m, kb, r) {
    let v = 0;
    if (r[0] === 1) v = r[1];
    else if (r[0] === 2) for (const [s, ob] of objs(m)) if (ob.tpl === r[1]) { v = s; break; }
    if (r[0] === 0 || m.r32(kb + 0x6C) !== v) w32(m, kb + 0x6C, v);
  }
  function encSnap(me, seq, k, m) {
    const b = new Uint8Array(8 + KSZ + 8), dv = new DataView(b.buffer);
    b[0] = 0; b[1] = me; dv.setUint32(2, seq, true); dv.setUint16(6, k, true);
    const kb = kirby(me);
    for (let j = 0; j < KSZ; j++) b[8 + j] = m.r8(kb + j);
    const r = ref6C(m, kb); dv.setUint32(8 + KSZ, r[0], true); dv.setUint32(12 + KSZ, r[1], true);
    return b;
  }
  // retrato de um Kirby do computador: {seq, id, Kirby, cérebro}
  function encCpu(me, seq, id, m) {
    const b = new Uint8Array(8 + KSZ + IASZ + 8), dv = new DataView(b.buffer);
    b[0] = 3; b[1] = me; dv.setUint32(2, seq, true); b[6] = id;
    const kb = kirby(id), a = ia(id);
    for (let j = 0; j < KSZ; j++) b[8 + j] = m.r8(kb + j);
    for (let j = 0; j < IASZ; j++) b[8 + KSZ + j] = m.r8(a + j);
    const r = ref6C(m, kb); dv.setUint32(8 + KSZ + IASZ, r[0], true); dv.setUint32(12 + KSZ + IASZ, r[1], true);
    return b;
  }
  // chefes: {seq, quantos, [molde, objeto 0xB4]...}
  function encChefes(me, seq, lista, m) {
    const b = new Uint8Array(8 + lista.length * (4 + OSZ)), dv = new DataView(b.buffer);
    b[0] = 4; b[1] = me; dv.setUint32(2, seq, true); b[6] = lista.length;
    lista.forEach(([s, tpl], k) => { const o = 8 + k * (4 + OSZ); dv.setUint32(o, tpl, true); for (let j = 0; j < OSZ; j++) b[o + 4 + j] = m.r8(s + j); });
    return b;
  }
  // copia o chefe do P1, menos: vida (+0x80: vai pelos avisos de quem bate, senão o golpe contaria duas vezes), tipo,
  // ponteiros para coisas deste aparelho (+0x6C, +0x70, +0x74 e qualquer outro que não aponte para a ROM ou um Kirby) e
  // o desenho na VRAM. As funções de comportamento (+0x78, +0x7C) apontam para a ROM: vão junto
  function copiaChefe(m, s, c) {
    const cp = (a, z) => { for (let j = a; j < z; j++) m.w8(s + j, c[j]); };
    const ptr = (a) => { const v = (c[a] | c[a + 1] << 8 | c[a + 2] << 16 | c[a + 3] << 24) >>> 0;
      if (!v || (v >= 0x08000000 && v < 0x0A000000) || (v >= KIRBYS && v < KIRBYS + 4 * KSZ)) cp(a, a + 4); };
    cp(0x04, 0x10); cp(0x1C, 0x1E); cp(0x2A, 0x2B); cp(0x38, 0x6C);
    ptr(0x78); ptr(0x7C); cp(0x83, 0x8C); ptr(0x8C); cp(0x90, 0xAC); ptr(0xAC);
  }
  // o cérebro copiado, menos os ponteiros para objetos (o mesmo inimigo pode estar em outro endereço aqui)
  function copiaIA(m, id, c) {
    const a = ia(id), fora = (j) => (j >= 0x48 && j < 0x4C) || (j >= 0x4C && j < 0x7C && ((j - 0x4C) % 0xC) >= 4 && ((j - 0x4C) % 0xC) < 8);
    for (let j = 0; j < IASZ; j++) if (!fora(j)) m.w8(a + j, c[j]);
  }
  function encEv(me, id, ev) {
    const b = new Uint8Array(16), dv = new DataView(b.buffer);
    b[0] = 1; b[1] = me; dv.setUint32(2, id, true); dv.setUint32(6, ev.tpl, true); dv.setInt16(10, ev.hp, true); b[12] = ev.atk; b[13] = ev.eng ? 1 : 0;
    dv.setInt16(14, ev.dano, true);   // quanto tirou: quem recebe subtrai da vida que tem (dois batendo juntos somam)
    return b;
  }
  function encHab(me, id, dono) { const b = new Uint8Array(7); b[0] = 2; b[1] = me; new DataView(b.buffer).setUint32(2, id, true); b[6] = dono; return b; }
  function decode(b) {
    if (!b || b.length < 2) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    const r6 = (o) => b.length >= o + 8 ? [dv.getUint32(o, true), dv.getUint32(o + 4, true)] : null;
    if (b[0] === 0 && b.length >= 8 + KSZ) return { t: 0, from: b[1], seq: dv.getUint32(2, true), k: dv.getUint16(6, true), kb: b.slice(8, 8 + KSZ), r6: r6(8 + KSZ) };
    if (b[0] === 4 && b.length >= 8) { const lista = []; for (let k = 0; k < b[6] && 8 + (k + 1) * (4 + OSZ) <= b.length; k++) { const o = 8 + k * (4 + OSZ); lista.push([dv.getUint32(o, true), b.slice(o + 4, o + 4 + OSZ)]); } return { t: 4, from: b[1], seq: dv.getUint32(2, true), lista }; }
    if (b[0] === 3 && b.length >= 8 + KSZ + IASZ) return { t: 3, from: b[1], seq: dv.getUint32(2, true), id: b[6], kb: b.slice(8, 8 + KSZ), ia: b.slice(8 + KSZ, 8 + KSZ + IASZ), r6: r6(8 + KSZ + IASZ) };
    if (b[0] === 2 && b.length >= 7) return { t: 2, from: b[1], id: dv.getUint32(2, true), dono: b[6] };
    if (b[0] === 1 && b.length >= 14) return { t: 1, from: b[1], id: dv.getUint32(2, true), tpl: dv.getUint32(6, true), hp: dv.getInt16(10, true), atk: b[12], eng: !!b[13], dano: b.length >= 16 ? dv.getInt16(14, true) : null };
    return null;
  }

  // m = memória do MEU GBA (kncore ram), me = minha vaga, n = jogadores, romWrite(off, bytes),
  // send(bytes, confiavel) = manda para todos (retrato: pode se perder; aviso: não pode)
  function create(o) {
    const { m, me, n, romWrite, send } = o, esp = o.especial | 0;   // esp: Meta Knight (byte da defesa por jogador)
    const peer = [];
    for (let i = 0; i < n; i++) peer.push({ fila: [], soube: null, ultimo: -1, visto: null, vistoSeq: -9, chegou: 0, pulos: 0, mudo: 0 });
    const cpu = [0, 1, 2, 3].map(() => ({ fila: [], ultimo: -1 }));
    const chefes = { fila: [], ultimo: -1 };   // retratos dos chefes (só quem não é o P1)   // retratos dos Kirbys do computador (só quem não é o P1)
    const hist = [], ant = new Map(), porAviso = new Set(), eventos = [], vistos = new Set();
    let estAnt = new Map();   // estrelas de habilidade vistas no fim do quadro anterior (struct -> quem soltou)
    const estApagadas = new Set();   // apagadas por aviso: não reavisar
    let q = 0, evId = 0, puxa = [];
    const est = { mandados: 0, recebidos: 0, avisosM: 0, avisosR: 0, estrelas: 0, pulos: 0, teclas: 0, portas: 0, cpu: 0, chefes: 0 };

    function liga() {
      for (const [off, bytes] of P.patches) romWrite(off, new Uint8Array(bytes));
      for (const [off, bytes] of P.fantasma) romWrite(off, new Uint8Array(bytes));
      w32(m, P.bandeiras, m.r32(SIOFLAGS));   // o que a função do cabo devolve ao jogo
      m.w8(P.caixa, 0); m.w8(P.chamadas, 0);
    }
    // derrotado em outro aparelho: "golpe falso" do Kirby de quem bateu, pela rotina de golpe do próprio jogo
    function mata(s, atk) {
      const nn = m.r8(P.caixa);
      if (nn >= P.max) return;
      const G = P.golpes + nn * 0x80, kb = kirby(atk);
      for (let j = 0; j < 0x80; j += 2) m.w16(G + j, 0);
      m.w8(G, 2); w32(m, G + 0x40, m.r32(kb + 0x40)); w32(m, G + 0x44, m.r32(kb + 0x44)); m.w8(G + 0x56, atk); m.w8(G + 0x63, 1);
      m.w16(G + 0x64, 0x200); m.w16(G + 0x66, 0x200); w32(m, G + 0x68, 0x82); w32(m, G + 0x70, kb);
      w32(m, P.caixa + 4 + 4 * nn, s); m.w8(P.caixa, nn + 1);
    }
    function chama(fn, r0) {
      const nn = m.r8(P.chamadas);
      if (nn >= P.maxch) return false;
      w32(m, P.chamadas + 4 + 8 * nn, fn | 1); w32(m, P.chamadas + 8 + 8 * nn, r0); m.w8(P.chamadas, nn + 1);
      return true;
    }
    function recv(bytes) {
      const d = decode(bytes);
      if (!d || d.from === me || d.from >= n) return;
      if (d.t === 4) {   // chefes (vêm do P1)
        if (me === 0 || d.from !== 0 || d.seq <= chefes.ultimo) return;
        chefes.fila.push(d); chefes.fila.sort((a, b) => a.seq - b.seq);
        if (chefes.fila.length > 60) chefes.fila.splice(0, chefes.fila.length - 60);
        return;
      }
      if (d.t === 3) {   // Kirby do computador (vem do P1)
        if (me === 0 || d.from !== 0 || d.id < n || d.id > 3) return;
        const c = cpu[d.id];
        if (d.seq <= c.ultimo || c.fila.some(x => x.seq === d.seq)) return;
        c.fila.push(d); c.fila.sort((a, b) => a.seq - b.seq);
        if (c.fila.length > 60) c.fila.splice(0, c.fila.length - 60);
        return;
      }
      const p = peer[d.from];
      if (d.t === 0) {
        if (d.seq <= p.ultimo || p.fila.some(x => x.seq === d.seq)) return;   // velho ou repetido (veio pelos dois canais)
        p.fila.push(d); p.fila.sort((a, b) => a.seq - b.seq);
        if (p.fila.length > 60) p.fila.splice(0, p.fila.length - 60);
        p.chegou++;
      } else {
        const key = d.from + ":" + d.id;
        if (vistos.has(key)) return;
        vistos.add(key); if (vistos.size > 2000) vistos.clear();
        eventos.push(d);
      }
    }
    // antes de cada quadro
    function pre() {
      // estrela de habilidade que sumiu em outro aparelho (alguém comeu): some aqui também
      for (const ev of eventos.filter(e => e.t === 2)) {
        est.avisosR++;
        for (const [s, d] of estrelasHab(m)) if (d === ev.dono) { w32(m, s + 8, m.r32(s + 8) | 0x1000); estApagadas.add(s); }
      }
      for (let j = eventos.length - 1; j >= 0; j--) if (eventos[j].t === 2) eventos.splice(j, 1);
      const agora = eventos.length ? objs(m) : null;
      for (const ev of eventos.splice(0)) {
        let ob = null, s = 0;
        for (const [ss, x] of agora) if (x.tpl === ev.tpl) { ob = x; s = ss; break; }
        if (!ob || ob.hp <= 0) continue;
        const nv = ev.dano != null && ev.hp > 0 ? ob.hp - ev.dano : ev.hp;   // golpe que matou: morre aqui também
        if (!(nv < ob.hp)) continue;
        est.avisosR++;
        ob.hp = nv; ev.hp = nv;
        // dano que não mata: só a vida; a referência do quadro anterior acompanha (senão viraria eco) e os MEUS golpes
        // seguintes nesse inimigo continuam sendo avisados (antes ele ficava marcado e um chefe perdia golpes)
        if (ev.hp > 0) { m.w16(s + 0x80, ev.hp & 0xFFFF); const a0 = ant.get(s); if (a0 && a0.tpl === ob.tpl) a0.hp = Math.min(a0.hp, ev.hp); continue; }
        porAviso.add(s);
        if (ob.tipo >= 0x5E && ob.tipo <= 0x6C) { m.w16(s + 0x80, 0); w32(m, s + 8, ob.fl | 0x1000); }   // comida/item: só some
        else if (ev.eng) puxa.push({ s, atk: ev.atk, n: 0 });
        else mata(s, ev.atk);
      }
      // engolido pelo amigo: vai até a boca dele e some (a boca cheia vem do espelho)
      puxa = puxa.filter(p => {
        if (m.r8(p.s) !== 1) return false;
        const kk = kirby(p.atk), kx = s32(m, kk + 0x40), ky = s32(m, kk + 0x44), ox = s32(m, p.s + 0x40), oy = s32(m, p.s + 0x44);
        const dx = kx - ox, dy = ky - oy;
        m.w16(p.s + 0x80, 1);
        if ((Math.abs(dx) < 10 * 256 && Math.abs(dy) < 10 * 256) || ++p.n > 40) { m.w16(p.s + 0x80, 0); w32(m, p.s + 8, m.r32(p.s + 8) | 0x1000); return false; }
        const v = Math.round((0.5 + p.n * 0.2) * 256), dist = Math.hypot(dx, dy) || 1, f = Math.min(1, v / dist);
        w32(m, p.s + 0x40, ox + Math.trunc(dx * f)); w32(m, p.s + 0x44, oy + Math.trunc(dy * f)); m.w16(p.s + 0x50, 0); m.w16(p.s + 0x52, 0);
        return true;
      });
      m.w16(D + 4, m.r16(D + 4) & ~8);   // sem conferência de sincronia: os mundos são diferentes de propósito
      const quadro = m.r32(D), u6 = m.r8(D + 6);
      for (let i = 0; i < n; i++) {
        if (i === me) continue;
        const p = peer[i], kb = kirby(i);
        if (p.fila.length) {
          while (p.fila.length > MAXFILA) { p.fila.shift(); p.pulos++; est.pulos++; }
          p.soube = p.fila.shift(); p.ultimo = p.soube.seq;
          const a = p.visto, b = p.soube.kb;
          // entrando numa porta/espelho (aqui ou no retrato): o jogo daqui faz a entrada inteira sozinho com as teclas
          // do amigo, como no cabo. Copiar o retrato no meio dela (o dono já trocou de sala e apagou a porta) deixava
          // este GBA preso carregando uma sala que não existe: o amigo de quem recebe congelava
          const stB = (b[0x78] | b[0x79] << 8 | b[0x7A] << 16 | b[0x7B] << 24) >>> 0;
          if (PORTA.has(m.r32(kb + 0x78)) || PORTA.has(stB)) est.portas++;
          else { espelho(m, kb, b); if (p.soube.r6) poe6C(m, kb, p.soube.r6); }
          // cuspiu num retrato que se perdeu: o jogo daqui não refez o passo, então a estrela é pedida ao jogo
          if (a && p.soube.seq > p.vistoSeq + 1 && (a[8] & 0x80) && !(b[8] & 0x80) && [38, 73].includes(b[0xD4] | b[0xD5] << 8) && !temEstrela(m, kb)) {
            m.w8(kb + 0xDD, a[0xDD]);
            if (chama(ESTRELA, kb)) est.estrelas++;
          }
          p.visto = b; p.vistoSeq = p.soube.seq;
        }
        // sem notícia há meio segundo (caiu, aba no fundo): solta os botões dele, senão o Kirby seguia andando sozinho
        p.mudo = p.fila.length || p.ultimo !== p.contou ? 0 : p.mudo + 1; p.contou = p.ultimo;
        const k = p.soube && p.mudo <= MUDO ? p.soube.k : 0;
        if (esp) m.w8(esp + i, k & 0x400 ? 1 : 0);
        pacote(k, quadro, u6).forEach((x, j) => m.w16(RECV + i * BLK + 2 * j, x));
      }
      // Kirbys do computador: o retrato e o cérebro do P1 (o cérebro daqui continua de onde o dele parou)
      if (me !== 0) for (let id = n; id < Math.min(4, m.r8(NKIRBYS)); id++) {
        const c = cpu[id];
        if (!c.fila.length) continue;
        while (c.fila.length > MAXFILA) c.fila.shift();
        const d = c.fila.shift(); c.ultimo = d.seq;
        const kb = kirby(id), stB = (d.kb[0x78] | d.kb[0x79] << 8 | d.kb[0x7A] << 16 | d.kb[0x7B] << 24) >>> 0;
        if (PORTA.has(m.r32(kb + 0x78)) || PORTA.has(stB)) { est.portas++; continue; }
        espelho(m, kb, d.kb); if (d.r6) poe6C(m, kb, d.r6); copiaIA(m, id, d.ia); est.cpu++;
      }
      // chefes: o objeto do P1 por cima do daqui (achado pelo molde, igual nos dois)
      if (me !== 0 && chefes.fila.length) {
        while (chefes.fila.length > MAXFILA) chefes.fila.shift();
        const d = chefes.fila.shift(); chefes.ultimo = d.seq;
        const aqui = objs(m);
        // chefe agarrando o MEU Kirby (sub_0804E60C, +0x6C = o chefe): o agarrão é uma sequência do chefe; deixa o daqui
        // terminar (a cópia do P1, que não está agarrando ninguém, o prendia para sempre) e volta a copiar depois
        const agarra = m.r32(kirby(me) + 0x78) === AGARRADO ? m.r32(kirby(me) + 0x6C) : 0;
        for (const [tpl, c] of d.lista) for (const [s, ob] of aqui) if (ob.tpl === tpl && eChefe(ob.tipo) && !(ob.fl & 0x1000)) { if (s !== agarra) { copiaChefe(m, s, c); est.chefes++; } break; }
      }
    }
    // depois de cada quadro: meu retrato e os inimigos que eu acertei
    function post(minhas) {
      hist[q] = minhas & 0x7FF;   // 0x400 = Especial (defesa do Meta Knight): vai junto no retrato; o pacote do cabo usa só 10 bits
      if (hist[q]) est.teclas++;   // quadros em que o meu GBA recebeu algum botão (para o log)
      delete hist[q - 16];
      send(encSnap(me, q, hist[q + 1 - LAG] || 0, m), false);
      if (me === 0) for (let id = n; id < Math.min(4, m.r8(NKIRBYS)); id++) send(encCpu(me, q, id, m), false);
      const agora = objs(m);
      if (me === 0) { const lista = []; for (const [s, ob] of agora) if (eChefe(ob.tipo) && !(ob.fl & 0x1000)) lista.push([s, ob.tpl]); if (lista.length) send(encChefes(me, q, lista.slice(0, 6), m), false); }
      est.mandados++;
      for (const [s, ob] of agora) {
        const a0 = ant.get(s);
        if (a0 && a0.tpl === ob.tpl && ob.hp < a0.hp && a0.hp > 0 && !porAviso.has(s)) {
          const h = m.r32(s + 0x6C), quem = h >= KIRBYS && h < KIRBYS + 4 * KSZ && (h - KIRBYS) % KSZ === 0 ? (h - KIRBYS) / KSZ : me;
          send(encEv(me, ++evId, { tpl: ob.tpl, hp: ob.hp, dano: a0.hp - ob.hp, atk: quem, eng: ob.hp <= 0 && !!(ob.fl & 0x40000) && !(ob.fl & 0x01000000) }), true);
          est.avisosM++;
        }
      }
      for (const s of porAviso) if (!agora.has(s) || agora.get(s).tpl !== (ant.get(s) || {}).tpl) porAviso.delete(s);
      ant.clear(); for (const [s, ob] of agora) ant.set(s, ob);
      // estrela de habilidade que sumiu aqui (comida por alguém daqui, ou o tempo dela acabou): os outros apagam a dela
      const estAgora = estrelasHab(m);
      for (const [s, d] of estAnt) if (!estAgora.has(s) && !estApagadas.has(s)) { send(encHab(me, ++evId, d), true); est.avisosM++; }
      estApagadas.clear(); estAnt = estAgora;
      q++;
    }
    // para o log: quantos retratos de cada um chegaram e foram pulados
    function medidas() {
      const r = { ...est, peers: {}, salas: [] };
      for (let i = 0; i < n; i++) r.salas.push(m.r16(kirby(i) + 0x60));
      r.kirbys = []; for (let i = 0; i < n; i++) r.kirbys.push([m.r32(kirby(i) + 0x78).toString(16), m.r16(kirby(i) + 0xD4), s32(m, kirby(i) + 0x40) >> 8, i === me ? (hist[q - 1] || 0) : (peer[i].soube ? peer[i].soube.k : -1)]);
      r.local = m.r8(0x0203AD3C); r.bandeiras = m.r32(P.bandeiras); r.x = (s32(m, kirby(me) + 0x40) >> 8);
      for (const k of Object.keys(est)) est[k] = 0;
      for (let i = 0; i < n; i++) if (i !== me) { const p = peer[i]; r.peers[i] = { chegou: p.chegou, pulos: p.pulos, fila: p.fila.length }; p.chegou = 0; }
      return r;
    }
    return { liga, pre, post, recv, medidas };
  }

  // ------------------------------------------------------------------ jogo SOLO (sem sala, sem menu de multiplayer)
  // Cada um joga o seu jogo, com o seu save. O amigo assume um Kirby do computador no meu mundo (entra.py: os botões
  // dele; espelho: o estado dele; fantasma: ele não bate em nada aqui) e muda de sala junto (sub_0805BDF4). Inimigos:
  // o dano que eu dou é avisado. Chefes: manda quem está há mais tempo na sala. Amigo sumiu: o computador reassume.
  // Mensagens: 5 = retrato, 6 = chefes, 1 = dano em inimigo, 2 = estrela de habilidade que sumiu.
  const MAIN_FLAGS = 0x03002440, SOME = 120, ESPERA_LEVA = 60, NOVATO = 120;
  // Meta Knight (game.js amAlteracoes): byte de quantos "jogadores" o hack enxerga; botões Especial/Cutter por jogador; e o
  // estado que o hack guarda por jogador (espada guardada, habilidade anterior, defesa, giro, dança, Cutter, espada)
  const MK_JOGADORES = 0x0203F9F0, MK_ESPECIAL = 0x0203FFB8, MK_CUTTER = 0x0203FFD0, PALETA_KIRBY = 0x0803E558;
  const TINTA = 0x0203AD1C;   // gUnk_0203AD1C[jogador]: é por ela que o hack sabe quem é o Meta Knight (7 = Sapphire)
  const MK_ESTADO = [TINTA, 0x0203FFA4, 0x0203FFA8, 0x0203FFAC, 0x0203FFBC, 0x0203FFC0, 0x0203FFD8, 0x0203FFDC];
  // blocos e botões valem para os dois. Mapa: colisão da sala em gUnk_02024ED0[mapa] (gCurLevelInfo[0] diz qual); quebrou
  // ou abriu = mudou um byte ali: aviso a posição e o outro aplica a troca da própria sala (entra.py quebra). Marcas de
  // "já quebrado/apertado" (sub_08001678): por sala, do jogo todo e permanentes (botões grandes); só os bits que LIGAM
  // enquanto se joga junto viajam (nunca o progresso antigo de um save para o outro)
  const NIVEL = 0x02023530, COLISAO = 0x02024ED0, MAPA = 0x820, ASSENTA = 45;
  const MARCAS = [[0x02023358, 4], [0x02023368, 0x20], [0x02028BF0, 0x20]];
  function mapa(m) {
    const slot = m.r8(NIVEL + 0x65E), larg = m.r16(NIVEL + 0xBC) >> 4, alt = m.r16(NIVEL + 0xBE) >> 4;
    return { slot, larg, base: COLISAO + slot * MAPA, n: Math.min(MAPA, larg * alt) };
  }
  const marca = (cat, slot, i) => MARCAS[cat][0] + (cat === 0 ? 4 * slot : 0) + i;
  function encBlocos(me, sala, lista) {
    const b = new Uint8Array(6 + 3 * lista.length), dv = new DataView(b.buffer);
    b[0] = 7; b[1] = me; dv.setUint16(2, sala, true); dv.setUint16(4, lista.length, true);
    lista.forEach((v, i) => b.set(v, 6 + 3 * i));
    return b;
  }
  function encMarca(me, sala, cat, i, bits) { const b = new Uint8Array(7); b[0] = 8; b[1] = me; new DataView(b.buffer).setUint16(2, sala, true); b[4] = cat; b[5] = i; b[6] = bits; return b; }
  // jogando uma fase no solo (não no título, menus, demonstração nem multiplayer)
  function naFaseSolo(m) {
    return !!m && m.r8(MULTI) === 0 && m.r8(NKIRBYS) === 4 && m.r8(0x0203AD30) === 1 && (m.r32(MAIN_FLAGS) & 0x10) !== 0 &&
      (m.r32(0x0203AD10) & 0x12) === 0 && m.r16(KIRBYS + 0x60) !== 0;
  }
  function encSolo(me, seq, k, sala, idade, m) {
    const b = new Uint8Array(16 + KSZ + MK_ESTADO.length), dv = new DataView(b.buffer);
    b[0] = 5; b[1] = me; dv.setUint32(2, seq, true); dv.setUint16(6, k, true); dv.setUint16(8, sala, true); dv.setUint32(10, idade, true);
    for (let j = 0; j < KSZ; j++) b[16 + j] = m.r8(KIRBYS + j);
    MK_ESTADO.forEach((a, j) => { b[16 + KSZ + j] = m.r8(a); });
    return b;
  }
  function encSoloChefes(me, seq, sala, idade, lista, m) {
    const b = new Uint8Array(14 + lista.length * (6 + OSZ)), dv = new DataView(b.buffer);
    b[0] = 6; b[1] = me; dv.setUint32(2, seq, true); dv.setUint16(6, sala, true); dv.setUint32(8, idade, true); b[12] = lista.length;
    lista.forEach(([s, ob], i) => { const o = 14 + i * (6 + OSZ); dv.setUint32(o, ob.tpl, true); dv.setInt16(o + 4, ob.hp, true); for (let j = 0; j < OSZ; j++) b[o + 6 + j] = m.r8(s + j); });
    return b;
  }
  function decodeSolo(b) {
    if (!b || b.length < 2) return null;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (b[0] === 5 && b.length >= 16 + KSZ) return { t: 5, from: b[1], seq: dv.getUint32(2, true), k: dv.getUint16(6, true), sala: dv.getUint16(8, true), idade: dv.getUint32(10, true), kb: b.slice(16, 16 + KSZ), mk: b.slice(16 + KSZ, 16 + KSZ + MK_ESTADO.length) };
    if (b[0] === 6 && b.length >= 14) {
      const lista = [];
      for (let i = 0; i < b[12] && 14 + (i + 1) * (6 + OSZ) <= b.length; i++) { const o = 14 + i * (6 + OSZ); lista.push({ tpl: dv.getUint32(o, true), hp: dv.getInt16(o + 4, true), ob: b.slice(o + 6, o + 6 + OSZ) }); }
      return { t: 6, from: b[1], seq: dv.getUint32(2, true), sala: dv.getUint16(6, true), idade: dv.getUint32(8, true), lista };
    }
    if (b[0] === 7 && b.length >= 6) {
      const dv7 = new DataView(b.buffer, b.byteOffset, b.byteLength), lista = [];
      for (let i = 0; i < dv7.getUint16(4, true) && 6 + 3 * (i + 1) <= b.length; i++) lista.push([b[6 + 3 * i], b[7 + 3 * i], b[8 + 3 * i]]);
      return { t: 7, from: b[1], sala: dv7.getUint16(2, true), lista };
    }
    if (b[0] === 8 && b.length >= 7 && b[4] < 3 && b[5] < MARCAS[b[4]][1]) return { t: 8, from: b[1], sala: b[2] | b[3] << 8, cat: b[4], i: b[5], bits: b[6] };
    if (b[0] === 1 || b[0] === 2) return decode(b);
    return null;
  }
  // como o espelho da sala, MENOS o id (+0x56): aqui o Kirby do amigo é o meu Kirby 1, 2 ou 3
  function espelhoSolo(m, kb, b) {
    const cp = (a, z) => { for (let j = a; j < z; j++) if (j !== 0x56) m.w8(kb + j, b[j]); };
    cp(0x04, 0x10); cp(0x38, 0x6C); cp(0x78, 0x7C); cp(0xD0, 0xE8); cp(0xEC, 0x1A8);
    for (const sp of [0x7C, 0xA4]) { cp(sp + 8, sp + 0x10); cp(sp + 0x1A, sp + 0x1B); }
  }

  // m = memória do meu GBA, me = minha vaga na conexão, romWrite, send(bytes, confiavel)
  function createSolo(o) {
    const { m, romWrite, send } = o, E = P.entra;
    let me = o.me | 0, q = 0, evId = 0, puxa = [], sala = 0, idade = 0, ligado = false, ativo = false;
    const peers = new Map();   // vaga na conexão -> { slot (meu Kirby), fila, soube, mudo, espera }
    const ant = new Map(), porAviso = new Set(), eventos = [], vistos = new Set(), estApagadas = new Set();
    let estAnt = new Map();
    // blocos e marcas: foto da sala para ver o que mudou, o que eu quebrei nesta visita, o que os amigos quebraram
    let colAnt = null, marcasAnt = null, mudouBloco = false;
    const quebrados = new Map(), blocosDeles = new Map(), tentados = new Set(), marcasNovas = [];
    function esquece() { colAnt = null; marcasAnt = null; quebrados.clear(); tentados.clear(); }
    // antes do quadro: aplica o que os amigos quebraram e apertaram
    function aplicaBlocos() {
      for (const d of marcasNovas.splice(0)) {
        if (d.cat === 0 && d.sala !== sala) continue;
        const p = mapa(m), a = marca(d.cat, p.slot, d.i);
        m.w8(a, m.r8(a) | d.bits);
        if (marcasAnt) marcasAnt[d.cat][d.i] |= d.bits;   // não é meu: não devolvo
        est.marcas++;
      }
      if (idade < ASSENTA) return;
      const p = mapa(m);
      let n = 0;
      for (const d of blocosDeles.values()) {
        if (d.sala !== sala) continue;
        for (const [x, y, col] of d.lista) {
          const i = y * p.larg + x;
          if (x >= p.larg || i >= p.n) continue;
          const aqui = m.r8(p.base + i), chave = i + ":" + aqui + ":" + col;
          if (aqui === col || tentados.has(chave) || n >= 2) continue;
          const B = E.blocoq + 8 * n;
          w32(m, B, x); w32(m, B + 4, y);
          if (chama(E.quebra, B)) { tentados.add(chave); n++; est.blocos++; }
        }
      }
    }
    // depois do quadro: o que mudou no meu mapa e nas minhas marcas
    function vigiaBlocos() {
      const p = mapa(m), assentado = idade >= ASSENTA;
      if (!assentado || !colAnt || colAnt.length !== p.n) {   // sala carregando: é a foto de partida
        colAnt = new Uint8Array(p.n);
        for (let i = 0; i < p.n; i++) colAnt[i] = m.r8(p.base + i);
        marcasAnt = MARCAS.map(([, n], cat) => Uint8Array.from({ length: n }, (_, i) => m.r8(marca(cat, p.slot, i))));
        return;
      }
      const mud = [];
      for (let i = 0; i < p.n; i++) { const v = m.r8(p.base + i); if (v !== colAnt[i]) { colAnt[i] = v; mud.push([i, v]); } }
      if (mud.length <= 24) for (const [i, v] of mud) { quebrados.set(i, [i % p.larg, i / p.larg | 0, v]); mudouBloco = true; }   // muitos de uma vez = mapa recarregado
      for (let cat = 0; cat < 3; cat++) for (let i = 0; i < MARCAS[cat][1]; i++) {
        const v = m.r8(marca(cat, p.slot, i)), ligou = v & ~marcasAnt[cat][i];
        marcasAnt[cat][i] = v;
        if (ligou && peers.size) send(encMarca(me, sala, cat, i, ligou), true);
      }
      // a lista desta visita: na hora que muda e de tempos em tempos (para quem chega depois)
      if (quebrados.size && (mudouBloco || q % 30 === 0) && [...peers.values()].some(x => x.soube && x.soube.sala === sala)) {
        mudouBloco = false;
        send(encBlocos(me, sala, [...quebrados.values()].slice(-200)), true);
      }
    }
    // mortos pelo amigo que ainda não tinham nascido aqui (o jogo só cria o inimigo perto da câmera): molde -> quem e onde.
    // Quando nascer, some. Vale enquanto ele continuar naquela sala (voltando, os inimigos renascem para os dois)
    const mortos = new Map();
    function enterra() {
      for (const [tpl, x] of mortos) { const p = peers.get(x.id); if (!p || !p.soube || p.soube.sala !== x.sala) mortos.delete(tpl); }
      if (!mortos.size) return;
      for (const [s, ob] of objs(m)) if (mortos.has(ob.tpl) && ob.hp > 0 && !(ob.fl & 0x1000)) { porAviso.add(s); w32(m, s + 8, ob.fl | 0x1000); }
    }
    const chefes = new Map();   // vaga -> último pacote de chefes dele
    const est = { mandados: 0, recebidos: 0, avisosM: 0, avisosR: 0, levas: 0, chefes: 0, blocos: 0, marcas: 0 };
    const remoto = (slot, v) => w32(m, E.remoto + 4 * slot, v >>> 0);
    function liga() {
      for (const lista of [P.patches, P.fantasma, E.patches]) for (const [off, bytes] of lista) romWrite(off, new Uint8Array(bytes));
      w32(m, P.bandeiras, 0); m.w8(P.caixa, 0); m.w8(P.chamadas, 0);
      for (let i = 0; i < 4; i++) remoto(i, 0);
      ligado = true;
    }
    function peer(id) {
      let p = peers.get(id);
      if (p) return p;
      const usados = new Set([...peers.values()].map(x => x.slot)), slot = [1, 2, 3].find(s => !usados.has(s));
      if (!slot) return null;
      p = { slot, fila: [], soube: null, ultimo: -1, mudo: 0, espera: 0, chegou: 0, cor: m.r8(kirby(slot) + 0xDF), tinta: m.r8(TINTA + slot), vista: 0xFF };
      peers.set(id, p);
      return p;
    }
    const daqui = (slot) => { for (const [id, p] of peers) if (p.slot === slot) return id; return -1; };
    // o amigo saiu: o Kirby volta a ser do computador
    function saiu(id) {
      const p = peers.get(id);
      if (!p) return;
      if (ativo) {   // o computador reassume, com a cor dele (sem isso ficava um Kirby azul ou um Meta Knight parado)
        remoto(p.slot, 0); m.w8(MK_ESPECIAL + p.slot, 0); m.w8(MK_CUTTER + p.slot, 0);
        m.w8(kirby(p.slot) + 0xDF, p.cor); m.w8(TINTA + p.slot, p.tinta); chama(PALETA_KIRBY, p.slot);
      }
      peers.delete(id); chefes.delete(id); blocosDeles.delete(id);
    }
    function solta() { for (const id of [...peers.keys()]) saiu(id); eventos.length = 0; mortos.clear(); esquece(); marcasNovas.length = 0; puxa = []; ant.clear(); porAviso.clear(); estAnt = new Map(); }
    function recv(bytes) {
      const d = decodeSolo(bytes);
      if (!d || d.from === me || !ativo) return;
      if (d.t === 5) {
        const p = peer(d.from);
        if (!p) return;
        // contador muito para trás = ele recarregou o jogo: começa de novo
        if (d.seq <= p.ultimo) { if (p.ultimo - d.seq < 600) return; p.fila.length = 0; p.ultimo = -1; }
        if (p.fila.some(x => x.seq === d.seq)) return;
        p.fila.push(d); p.fila.sort((a, b) => a.seq - b.seq);
        if (p.fila.length > 60) p.fila.splice(0, p.fila.length - 60);
        p.chegou++; est.recebidos++;
      } else if (d.t === 6) chefes.set(d.from, d);
      else if (d.t === 7) blocosDeles.set(d.from, d);
      else if (d.t === 8) marcasNovas.push(d);
      else {
        const key = d.from + ":" + d.t + ":" + d.id;
        if (vistos.has(key)) return;
        vistos.add(key); if (vistos.size > 2000) vistos.clear();
        eventos.push(d);
      }
    }
    function mata(s, slot) {
      const nn = m.r8(P.caixa);
      if (nn >= P.max) return;
      const G = P.golpes + nn * 0x80, kb = kirby(slot);
      for (let j = 0; j < 0x80; j += 2) m.w16(G + j, 0);
      m.w8(G, 2); w32(m, G + 0x40, m.r32(kb + 0x40)); w32(m, G + 0x44, m.r32(kb + 0x44)); m.w8(G + 0x56, slot); m.w8(G + 0x63, 1);
      m.w16(G + 0x64, 0x200); m.w16(G + 0x66, 0x200); w32(m, G + 0x68, 0x82); w32(m, G + 0x70, kb);
      w32(m, P.caixa + 4 + 4 * nn, s); m.w8(P.caixa, nn + 1);
    }
    function chama(fn, r0) {
      const nn = m.r8(P.chamadas);
      if (nn >= P.maxch) return false;
      w32(m, P.chamadas + 4 + 8 * nn, fn | 1); w32(m, P.chamadas + 8 + 8 * nn, r0); m.w8(P.chamadas, nn + 1);
      return true;
    }
    function leva(slot, para, x, y) {
      const B = E.bloco + 16 * slot;
      w32(m, B, kirby(slot)); w32(m, B + 4, para); w32(m, B + 8, (x >> 12) & 0xFF); w32(m, B + 12, (y >> 12) & 0xFF);
      // o jogo não processa um Kirby do computador que está numa sala vazia (nunca terminaria a passagem): a marca
      // 0x2000 (sub_0803EE18) manda processar assim mesmo
      w32(m, kirby(slot) + 8, (m.r32(kirby(slot) + 8) | 0x2000) >>> 0);
      if (chama(E.leva, B)) est.levas++;
    }
    function avisos() {
      if (!eventos.length) return;
      const agora = objs(m);
      for (const ev of eventos.splice(0)) {
        const p = peers.get(ev.from);
        if (!p) continue;
        if (ev.t === 2) {   // estrela de habilidade: dono = vaga na conexão de quem soltou
          const dono = ev.dono === me ? 0 : (peers.get(ev.dono) || {}).slot;
          for (const [s, d] of estrelasHab(m)) if (d === dono) { w32(m, s + 8, m.r32(s + 8) | 0x1000); estApagadas.add(s); }
          continue;
        }
        let ob = null, s = 0;
        for (const [ss, x] of agora) if (x.tpl === ev.tpl) { ob = x; s = ss; break; }
        if (!ob) { if (ev.hp <= 0 && p.soube) mortos.set(ev.tpl, { id: ev.from, sala: p.soube.sala }); continue; }
        if (ob.hp <= 0) continue;
        const nv = ev.dano != null && ev.hp > 0 ? ob.hp - ev.dano : ev.hp;
        if (!(nv < ob.hp)) continue;
        est.avisosR++;
        ob.hp = nv;
        if (nv > 0) { m.w16(s + 0x80, nv & 0xFFFF); const a0 = ant.get(s); if (a0 && a0.tpl === ob.tpl) a0.hp = Math.min(a0.hp, nv); continue; }
        porAviso.add(s);
        if (ob.tipo >= 0x5E && ob.tipo <= 0x6C) { m.w16(s + 0x80, 0); w32(m, s + 8, ob.fl | 0x1000); }   // comida/item: só some
        else if (ev.eng) puxa.push({ s, atk: p.slot, n: 0 });
        else mata(s, p.slot);
      }
    }
    // engolido pelo amigo: vai até a boca dele e some
    function puxados() {
      puxa = puxa.filter(p => {
        if (m.r8(p.s) !== 1) return false;
        const kk = kirby(p.atk), ox = s32(m, p.s + 0x40), oy = s32(m, p.s + 0x44), dx = s32(m, kk + 0x40) - ox, dy = s32(m, kk + 0x44) - oy;
        m.w16(p.s + 0x80, 1);
        if ((Math.abs(dx) < 10 * 256 && Math.abs(dy) < 10 * 256) || ++p.n > 40) { m.w16(p.s + 0x80, 0); w32(m, p.s + 8, m.r32(p.s + 8) | 0x1000); return false; }
        const f = Math.min(1, Math.round((0.5 + p.n * 0.2) * 256) / (Math.hypot(dx, dy) || 1));
        w32(m, p.s + 0x40, ox + Math.trunc(dx * f)); w32(m, p.s + 0x44, oy + Math.trunc(dy * f)); m.w16(p.s + 0x50, 0); m.w16(p.s + 0x52, 0);
        return true;
      });
    }
    function amigos() {
      for (const [id, p] of [...peers]) {
        const kb = kirby(p.slot);
        let novo = false;
        if (p.fila.length) {
          while (p.fila.length > MAXFILA) p.fila.shift();
          p.soube = p.fila.shift(); p.ultimo = p.soube.seq; p.mudo = 0; novo = true;
        } else if (++p.mudo > SOME) { saiu(id); continue; }   // sumiu (caiu, fechou, foi para o menu)
        const d = p.soube;
        if (!d) continue;
        const b = d.kb, stB = (b[0x78] | b[0x79] << 8 | b[0x7A] << 16 | b[0x7B] << 24) >>> 0;
        const porta = PORTA.has(stB), outra = m.r16(kb + 0x60) !== d.sala;
        // atravessando uma porta ou em outra sala: sem botões aqui (o "cima" dele abriria a porta daqui também, e um Kirby
        // emprestado do computador não sabe terminar a passagem: ficava preso nela para sempre)
        remoto(p.slot, 0x80000000 | (p.mudo <= MUDO && !porta && !outra ? d.k & 0x3FF : 0));
        m.w8(MK_ESPECIAL + p.slot, p.mudo <= MUDO && d.k & 0x400 ? 1 : 0);
        m.w8(MK_CUTTER + p.slot, p.mudo <= MUDO && d.k & 0x800 ? 1 : 0);
        if (p.espera > 0) p.espera--;
        if (!novo || porta) continue;
        if (!outra) {
          espelhoSolo(m, kb, b);
          if (d.mk && d.mk.length === MK_ESTADO.length) MK_ESTADO.forEach((a, j) => m.w8(a + p.slot, d.mk[j]));
          // cor: a tinta que ele escolheu aparece aqui também (o jogo só repinta quando mandam). Sem tinta, fica a cor do
          // Kirby emprestado: copiar o rosa dele deixaria os dois iguais na minha tela
          const tinta = m.r8(TINTA + p.slot);
          if (tinta === 0xFF) m.w8(kb + 0xDF, p.cor);
          if (tinta !== p.vista && chama(PALETA_KIRBY, p.slot)) p.vista = tinta;
          continue;
        }
        // ele está em outra sala: o Kirby dele vai para lá
        if (p.espera > 0) continue;
        const dv = new DataView(b.buffer, b.byteOffset);
        leva(p.slot, d.sala, dv.getInt32(0x40, true), dv.getInt32(0x44, true)); p.espera = ESPERA_LEVA;
      }
    }
    // quem manda nos inimigos de uma sala é quem está nela há mais tempo (empate: vaga menor). O retrato chega com alguns
    // quadros de atraso: diferença pequena de idade conta como "juntos" (senão nenhum mandava)
    const manda = (id, dele) => dele > idade + 30 || (Math.abs(dele - idade) <= 30 && id < me);
    // inimigo ou chefe vivo (não comida, porta, botão...)
    const bicho = (ob) => ob.tipo <= 0x52 && ob.hp > 0 && !(ob.fl & 0x1000);
    // o mesmo inimigo tem de estar no mesmo lugar nas duas telas: copia o de quem manda; quem chega pega a vida que resta
    function chefesDele() {
      for (const [id, d] of chefes) {
        for (const c of d.lista) { const x = mortos.get(c.tpl); if (x && x.id === id) mortos.delete(c.tpl); }   // renasceu para ele
        if (d.sala !== sala || !manda(id, d.idade)) continue;
        const aqui = objs(m), agarra = m.r32(KIRBYS + 0x78) === AGARRADO ? m.r32(KIRBYS + 0x6C) : 0;
        for (const c of d.lista) for (const [s, ob] of aqui) if (ob.tpl === c.tpl && bicho(ob)) {
          // o que o MEU Kirby está sugando (0x40000) ou o chefe que me agarrou segue o jogo daqui até terminar
          if (s !== agarra && !(ob.fl & 0x40000) && !porAviso.has(s)) { copiaChefe(m, s, c.ob); est.chefes++; }
          if (idade < NOVATO && c.hp > 0 && c.hp < ob.hp) { m.w16(s + 0x80, c.hp); ant.delete(s); }
          break;
        }
      }
      chefes.clear();
    }
    // antes de cada quadro. Devolve false quando não estou numa fase (nada é mexido)
    function pre() {
      m.w8(MK_JOGADORES, naFaseSolo(m) ? 4 : m.r8(0x0203AD30));   // nunca 0 em jogo: o meu Meta Knight some
      if (!naFaseSolo(m)) { if (ativo) { solta(); ativo = false; } return false; }
      if (!ligado) liga();
      if (!ativo) { for (let i = 0; i < 4; i++) remoto(i, 0); m.w8(P.caixa, 0); m.w8(P.chamadas, 0); ativo = true; sala = 0; }
      const s = m.r16(KIRBYS + 0x60);
      if (s !== sala) { sala = s; idade = 0; esquece(); puxa = []; ant.clear(); porAviso.clear(); estAnt = new Map(); } else idade++;
      avisos(); enterra(); puxados(); amigos(); chefesDele(); aplicaBlocos();
      return true;
    }
    // depois de cada quadro, com os botões que o meu jogo acabou de usar
    function post(minhas) {
      if (!ativo || !naFaseSolo(m)) return;
      send(encSolo(me, q, minhas & 0xFFF, m.r16(KIRBYS + 0x60), idade, m), false);
      est.mandados++;
      const agora = objs(m);
      if (peers.size) {
        // só se algum amigo na minha sala segue os meus; inimigos comuns a cada 2 quadros, chefe em todos
        if ([...peers].some(([id, p]) => p.soube && p.soube.sala === sala && !manda(id, p.soube.idade))) {
          const lista = [...agora].filter(([, ob]) => bicho(ob)).sort((a, b) => eChefe(b[1].tipo) - eChefe(a[1].tipo)).slice(0, 12);
          if (lista.length && (q % 2 === 0 || eChefe(lista[0][1].tipo))) send(encSoloChefes(me, q, sala, idade, lista, m), false);
        }
        for (const [s, ob] of agora) {
          const a0 = ant.get(s);
          if (!a0 || a0.tpl !== ob.tpl || !(ob.hp < a0.hp) || a0.hp <= 0 || porAviso.has(s)) continue;
          const h = m.r32(s + 0x6C);
          if (h >= KIRBYS && h < KIRBYS + 4 * KSZ && daqui((h - KIRBYS) / KSZ | 0) >= 0) continue;   // Kirby emprestado a um amigo: quem avisa é ele
          send(encEv(me, ++evId, { tpl: ob.tpl, hp: ob.hp, dano: a0.hp - ob.hp, atk: 0, eng: ob.hp <= 0 && !!(ob.fl & 0x40000) && !(ob.fl & 0x01000000) }), true);
          est.avisosM++;
        }
      }
      for (const s of porAviso) if (!agora.has(s) || agora.get(s).tpl !== (ant.get(s) || {}).tpl) porAviso.delete(s);
      ant.clear(); for (const [s, ob] of agora) ant.set(s, ob);
      const estAgora = estrelasHab(m);
      for (const [s, d] of estAnt) if (peers.size && !estAgora.has(s) && !estApagadas.has(s)) {
        const dono = d === 0 ? me : daqui(d);
        if (dono >= 0) send(encHab(me, ++evId, dono), true);
      }
      estApagadas.clear(); estAnt = estAgora;
      vigiaBlocos();
      q++;
    }
    function medidas() {
      const r = { ...est, ativo, sala, peers: {} };
      for (const [id, p] of peers) { r.peers[id] = { slot: p.slot, chegou: p.chegou, fila: p.fila.length, sala: p.soube ? p.soube.sala : 0 }; p.chegou = 0; }
      for (const k of Object.keys(est)) est[k] = 0;
      return r;
    }
    const resumo = () => ({ amigos: peers.size, ativo });
    return { pre, post, recv, saiu, solta, medidas, resumo, eu: (v) => { if (v !== me) { solta(); me = v; } } };
  }

  // o multiplayer do jogo conectou (depois do OK com 2 ou mais): só para avisar; a troca mesmo é na fase
  function conectado(m) { return !!m && m.r8(MULTI) === 1; }
  const api = { supports, naFase, conectado, create, createSolo, naFaseSolo, decode, pacote, objs, patches: P };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.KirbyCoop = api;
})(typeof self !== "undefined" ? self : this);
