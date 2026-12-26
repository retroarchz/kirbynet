// Kirby & The Amazing Mirror: UM MUNDO SÓ (o do host). Todos tocam em "Jogar sozinho"; quando outro aparece no mesmo
// Wi-Fi e os dois estão numa fase, o de melhor prioridade (host) manda uma cópia exata do jogo dele e o outro passa a
// controlar um Kirby nesse mundo, com a própria tela, podendo ir para qualquer área. Os aparelhos rodam o MESMO jogo e
// só os botões viajam: inimigos, blocos, botões e chefes são um só, sem copiar nada.
//  - O host nunca espera ninguém. A cada quadro DO JOGO ele decide os botões dos 4 Kirbys (uma LINHA) e manda.
//  - Quem entrou só roda um quadro quando a linha dele chegou (e corre para alcançar se atrasar).
//  - O quadro do jogo é contado por um gancho (hack-fonte/kirbycoop/mundo.py): quadro que demora 2 de vídeo não desalinha.
//  - O jogo de quem entrou fica parado e guardado: o save dele não é tocado e, saindo, ele volta para onde estava.
//  - Cada linha leva o sorteio do host; se o do convidado diferir, ele pede uma cópia nova.
// Testado: hack-fonte/kirbycoop/teste/mundo4.js, mundo5.js (simulador) e mundosite.js (este módulo).
(function (root) {
  "use strict";
  const KC = typeof require !== "undefined" ? require("./kirbycoop.js") : root.KirbyCoop;
  // gerado por hack-fonte/kirbycoop/embute.py a partir de mundo.json (não editar à mão)
  const G = /*MUNDO*/{"mkf":33815028,"mkbtn":33815032,"mkant":33815036,"redesenha":150472709,"painel":150472789,"fila":33811968,"conta":33815008,"ligada":33815012,"sorteio":33815016,"patches":[[16254720,[119,180,47,76,37,104,1,53,37,96,46,72,0,104,46,73,8,96,46,72,0,104,0,40,49,208,63,32,40,64,0,1,43,73,68,24,32,104,168,66,41,209,0,38,112,0,4,48,0,25,2,136,144,5,128,13,1,33,201,7,8,67,37,73,9,120,142,66,0,211,0,32,177,0,35,77,73,25,8,96,80,5,192,15,33,73,136,85,16,5,192,15,32,73,136,85,208,4,192,15,31,73,136,85,144,4,192,15,30,73,136,85,80,4,192,15,29,73,136,85,1,54,4,46,214,219,240,181,0,38,27,76,160,93,27,77,169,93,168,85,0,40,12,208,0,41,10,209,24,76,160,93,1,33,72,64,160,85,0,40,3,209,48,28,21,75,0,240,9,248,1,54,4,46,232,219,240,188,8,188,158,70,119,188,17,75,24,71,24,71,192,70,224,249,3,2,216,104,0,3,232,249,3,2,228,249,3,2,0,238,3,2,48,173,3,2,0,249,3,2,184,255,3,2,208,255,3,2,248,249,3,2,228,255,3,2,240,255,3,2,248,249,3,2,252,249,3,2,244,249,3,2,89,229,3,8,69,4,248,8,16,181,130,176,4,28,0,169,1,170,11,75,0,240,19,248,0,168,1,169,9,75,0,240,14,248,9,75,0,240,11,248,8,72,96,67,8,73,64,24,8,75,0,240,4,248,2,176,16,188,1,188,0,71,24,71,173,8,0,8,81,210,3,8,57,52,0,8,104,6,0,0,48,53,2,2,249,25,0,8,0,181,5,72,0,104,5,75,0,240,5,248,4,75,0,240,2,248,1,188,0,71,24,71,16,0,0,3,61,44,21,8,181,56,3,8]],[1386132,[0,75,24,71,1,7,248,8]]]}/*FIM*/;

  const KIRBYS = 0x02020EE0, KSZ = 0x1A8, MULTI = 0x03002558, NKIRBYS = 0x0203AD44, NHUM = 0x0203AD30, LOCAL = 0x0203AD3C;
  const MAIN_FLAGS = 0x03002440, D10 = 0x0203AD10, TELA = 0x02023354, TINTA = 0x0203AD1C, PALETA_KIRBY = 0x0803E558;
  const MK_JOGADORES = 0x0203F9F0, MK_ESPECIAL = 0x0203FFB8, MK_CUTTER = 0x0203FFD0;
  // coroa do Kirby preto (metaknight/aponta.py), 1 byte por jogador: tecla 1 agora, no quadro anterior, ligada. Viaja junto do
  // "mk" de cada um: bit 0 = Meta Knight, bit 1 = coroa, bit 2 = mini Master Hand chamada (tecla V, metaknight/mao.py)
  const COKEY = 0x0203FFE4, COANT = 0x0203FFE8, COROA = 0x0203FFEC, MAOKEY = 0x0203FFF0, MAO = 0x0203FFF4;
  const leMK = (m, k) => (m.r8(G.mkf + k) & 1) | (m.r8(COROA + k) & 1) << 1 | (m.r8(MAO + k) & 1) << 2;
  const poeMK = (m, k, v) => { m.w8(G.mkf + k, v & 1); m.w8(COROA + k, v >> 1 & 1); m.w8(COANT + k, 1); m.w8(COKEY + k, 0); m.w8(MAO + k, v >> 2 & 1); m.w8(MAOKEY + k, 0); };
  const AVISO = 20, MUNDO = 22, LINHA = 23, TECLAS = 24, PEDIR = 25, FIM = 26;
  const NINGUEM = 255;
  const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, (v >>> 16) & 0xFFFF); };
  const agora = () => performance.now();

  // jogando uma fase com o mundo próprio ou o compartilhado (não título, menus, demonstração nem multiplayer do jogo)
  const naFase = (m) => !!m && m.r8(MULTI) === 0 && m.r8(NKIRBYS) === 4 && (m.r32(MAIN_FLAGS) & 0x10) !== 0 &&
    (m.r32(D10) & 0x12) === 0 && m.r16(KIRBYS + 0x60) !== 0;

  async function passa(bytes, Fluxo) {
    const s = new Blob([bytes]).stream().pipeThrough(new Fluxo("deflate-raw"));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  const comprime = (b) => passa(b, CompressionStream), abreZip = (b) => passa(b, DecompressionStream);

  // o que o motor precisa ter na ROM (no meu e no do convidado: a ROM não vai na cópia)
  function prepara(s) {
    const P = KC.patches;
    for (const lista of [P.patches, P.entra.patches, G.patches]) for (const [off, bytes] of lista) s.romWrite(off, new Uint8Array(bytes));
  }

  // O painel da fase (setas dos Kirbys, ícone e cor das vidas, nome da habilidade, barra do inimigo) foi montado para o
  // "jogador local" do host. No aparelho do convidado, o PRÓPRIO jogo monta de novo, como no começo de uma fase
  // (G.painel = sub_080338B4 depois de desfazer o antigo), já com o convidado como jogador local. Antes eu consertava
  // entrada por entrada e o nome da habilidade continuava o do host (ex.: MASTER do Meta Knight). Só desenho
  const PAINEL = 0x03000010, NOME_ROTA = 0x08034FA8;
  // A seta que aponta um Kirby fora da vista (e a carinha dele no topo) é desenhada no bloco do próprio Kirby, que fica
  // sobrando quando ele sai de vista. O Meta Knight (tinta Sapphire) continua escrevendo no bloco dele e apagava a seta,
  // que sumia. A seta dele passa a ter um bloco só dela no fim da memória de vídeo (o jogo reserva até 0x06014000); a
  // cor continua a do Knight. Só desenho: cada aparelho arruma o seu. Pegar o bloco de outro Kirby estragava o dele
  const SAPPHIRE = 7, SETA_KNIGHT = 0x06017800;   // 0x200 bytes por Knight
  function setaDoKnight(m) {
    const t = m.r32(PAINEL), main = t >= 0x03000000 && t < 0x03008000 ? m.r32(t + 8) : 0;
    if (!main) return;
    const fl = m.r16(t + 0x12), off = m.r16(t + 6), base = (fl & 0x10 ? 0x02000000 + off * 4 : 0x03000000 + off) + 0x20;
    const eu = m.r8(LOCAL);
    for (let i = 0; i < 4; i++) {
      if (i === eu || m.r8(TINTA + i) !== SAPPHIRE) continue;
      for (const [onde, v] of [[0, SETA_KNIGHT + 0x200 * i], [0xA0, SETA_KNIGHT + 0x200 * i + 0x80]]) {
        const s = base + onde + 0x28 * i;
        if (m.r32(s) !== v) w32(m, s, v);
      }
    }
  }
  // pede para o jogo chamar uma função dele no próximo quadro (caixa de chamadas do cabo.py)
  function chama(m, fn, r0) {
    const C = KC.patches.chamadas, n = m.r8(C);
    if (n >= KC.patches.maxch) return false;
    w32(m, C + 4 + 8 * n, fn | 1); w32(m, C + 8 + 8 * n, r0); m.w8(C, n + 1);
    return true;
  }
  // traz o Kirby i até o host: o computador deixa os dele em salas antigas, e quem entrava assumia o Kirby lá
  // (preso, com o mapa errado). sub_0805BDF4 (entra.py "leva") é a rotina do jogo que leva um Kirby para outra sala
  function traz(m, i) {
    const E = KC.patches.entra, B = E.bloco + 16 * i, k = KIRBYS + i * KSZ;
    w32(m, B, k); w32(m, B + 4, m.r16(KIRBYS + 0x60));
    w32(m, B + 8, (m.r32(KIRBYS + 0x40) >>> 12) & 0xFF); w32(m, B + 12, (m.r32(KIRBYS + 0x44) >>> 12) & 0xFF);
    w32(m, k + 8, (m.r32(k + 8) | 0x2000) >>> 0);   // processar mesmo numa sala sem ninguém
    chama(m, E.leva, B);
  }
  const PORTA = new Set([0x08055C15, 0x08055D9D]);   // Kirby entrando numa porta

  // o = { motor: meu motor, novo: async (save) => outro motor igual ao do host, saveInicial, me, send(bytes, confiavel),
  //       prio: () => lista de prioridades por vaga (menor = host), aviso(texto) }
  function create(o) {
    const meu = o.motor;
    let me = o.me | 0, q = 0;
    prepara(meu);
    const vistos = new Map();     // vaga -> último aviso dele
    const amigos = new Map();     // (host) vaga -> {kirby, teclas, ouvi, pronto, tinta}
    let modo = "solo";            // "solo" | "host" | "convidado"
    let epoca = (Math.random() * 60000) | 0;
    // host
    let linhaFeita = -1, ultima = null, mudou = false, mandando = false, fora = 0, salaMinha = 0, parado = 0;
    // convidado
    let mundo = null, dono = NINGUEM, kirbyMeu = 0, linhas = new Map(), maior = 0, chegada = 0, pediuEm = 0, carregando = 0, cinza = 0;
    let saiuEm = -1e9, teclasMandadas = -1, aplicadas = 0, cores = 0, sobe = 0;
    const est = { mandados: 0, recebidos: 0, copias: 0, desencontros: 0 };

    const minhaTinta = () => { const m = meu.ram(0); return m ? m.r8(TINTA) : 0xFF; };
    const meuMK = () => { const m = meu.ram(0); return m ? leMK(m, 0) : 0; };
    const prioDe = (vaga) => { const v = o.prio && o.prio(); return v && v[vaga] != null ? v[vaga] : 5; };
    const melhor = (a, b) => prioDe(a) < prioDe(b) || (prioDe(a) === prioDe(b) && a < b);
    const manda = (b, conf) => o.send(b, conf);

    // ---------- host ----------
    function linhaBytes(l) {
      const b = new Uint8Array(20), v = new DataView(b.buffer);
      b[0] = LINHA; b[1] = me; v.setUint16(2, epoca, true); v.setUint32(4, l.n, true); v.setUint32(8, l.sorteio, true);
      l.k.forEach((k, i) => v.setUint16(12 + 2 * i, k, true));
      return b;
    }
    function escreveFila(m, n, k) {
      const e = G.fila + (n & 63) * 16;
      w32(m, e, n);
      for (let i = 0; i < 4; i++) m.w16(e + 4 + 2 * i, k[i]);
    }
    // os humanos são os Kirbys 0..n-1: quem entra ou sai muda a conta, e todos recebem uma cópia nova
    function arruma(m) {
      for (const a of amigos.values()) if (a.kirby) a.mk = leMK(m, a.kirby);   // trocou de Meta Knight aqui dentro
      let i = 1;
      for (const a of amigos.values()) {
        a.kirby = i++;
        poeMK(m, a.kirby, a.mk); m.w8(G.mkant + a.kirby, 0); m.w8(G.mkbtn + a.kirby, 0);
        // a cor que ELE escolheu vale no mundo (sem tinta = rosa, como no jogo dele), não a da vaga (amarelo, vermelho, verde).
        // TINTA é o que o jogo usa quando o Kirby renasce; kirby->color (+0xDF) é a cor que ele pinta agora
        const cor = a.tinta === 0xFF || a.tinta == null ? 0 : a.tinta;
        m.w8(TINTA + a.kirby, cor); m.w8(KIRBYS + a.kirby * KSZ + 0xDF, cor);
        chama(m, PALETA_KIRBY, a.kirby);
      }
      m.w8(NHUM, i);
      for (let k = i; k < 4; k++) poeMK(m, k, 0);
      for (let k = i; k < 4; k++) { w32(m, KC.patches.entra.remoto + 4 * k, 0); m.w8(MK_ESPECIAL + k, 0); m.w8(MK_CUTTER + k, 0); }
      mudou = true;
    }
    function acaba(m) {
      if (m) {
        w32(m, G.ligada, 0);
        m.w8(NHUM, 1);
        for (let k = 1; k < 4; k++) { poeMK(m, k, 0); m.w8(G.mkbtn + k, 0); }
        for (let k = 0; k < 4; k++) { w32(m, KC.patches.entra.remoto + 4 * k, 0); m.w8(MK_ESPECIAL + k, 0); m.w8(MK_CUTTER + k, 0); }
      }
      amigos.clear(); modo = "solo"; linhaFeita = -1; ultima = null; mudou = false; fora = 0;
    }
    function entra(vaga, a) {
      const m = meu.ram(0);
      if (modo === "solo") { modo = "host"; linhaFeita = -1; ultima = null; w32(m, G.ligada, 1); }
      amigos.set(vaga, { kirby: 0, teclas: 0, ouvi: agora(), pronto: false, tinta: a.tinta, mk: a.mk, chegando: 1 });
      arruma(m);
    }
    function tira(vaga) {
      if (!amigos.delete(vaga)) return;
      const m = meu.ram(0);
      if (!amigos.size) acaba(m); else arruma(m);
    }
    // quem está entrando é trazido para junto de mim ANTES da cópia. true = todos chegaram (ou desisti de esperar)
    function chegaram(m) {
      const sala = m.r16(KIRBYS + 0x60);
      if (sala !== salaMinha || PORTA.has(m.r32(KIRBYS + 0x78))) { salaMinha = sala; parado = 0; } else parado++;
      let todos = true;
      for (const a of amigos.values()) {
        if (!a.chegando) continue;
        const t = a.chegando++;
        if (t > 600) { a.chegando = 0; continue; }
        todos = false;
        if (parado < 20) continue;   // estou atravessando uma porta: espero assentar
        if (!a.levado || (t - a.levado > 90 && m.r16(KIRBYS + a.kirby * KSZ + 0x60) !== sala)) { traz(m, a.kirby); a.levado = t; }
        else if (t - a.levado > 30 && m.r16(KIRBYS + a.kirby * KSZ + 0x60) === sala) a.chegando = 0;
      }
      return todos;
    }
    async function copia() {
      mandando = true; mudou = false;
      epoca = (epoca + 1) & 0xFFFF;
      const m = meu.ram(0), n = m.r32(G.conta);
      const foto = meu.snapshot(), total = foto.keep.reduce((t, [a, b]) => t + b - a, 0);
      const crua = foto.buf.slice(0, total), keep = new TextEncoder().encode(JSON.stringify(foto.keep));
      const save = o.saveInicial || new Uint8Array(0), donos = [me, NINGUEM, NINGUEM, NINGUEM];
      for (const [vaga, a] of amigos) { donos[a.kirby] = vaga; a.pronto = false; a.ouvi = agora(); }
      const ep = epoca;
      if (ultima && ultima.n > n) manda(linhaBytes(ultima), true);   // a linha do quadro seguinte já foi decidida
      const zip = await comprime(crua);
      mandando = false;
      if (modo !== "host" || ep !== epoca) return;
      const b = new Uint8Array(20 + save.length + keep.length + zip.length), v = new DataView(b.buffer);
      b[0] = MUNDO; b[1] = me; v.setUint16(2, ep, true); b.set(donos, 4); v.setUint32(8, n, true);
      v.setUint32(12, save.length, true); v.setUint32(16, keep.length, true);
      b.set(save, 20); b.set(keep, 20 + save.length); b.set(zip, 20 + save.length + keep.length);
      manda(b, true); est.copias++;
    }
    // um quadro de vídeo no host: decide os botões do próximo quadro do jogo e roda
    function quadroHost(teclas, m) {
      for (const [vaga, a] of [...amigos]) if (agora() - a.ouvi > (a.pronto ? 5000 : 30000)) { tira(vaga); }
      if (modo !== "host") return false;
      if (naFase(m)) fora = 0;
      else if (++fora > 240) {   // fui para o título/menu: o mundo acabou
        manda(Uint8Array.of(FIM, me), true); acaba(m); return false;
      }
      if (mudou && !mandando && chegaram(m)) copia();
      const c = m.r32(G.conta);
      if (c !== linhaFeita) {
        linhaFeita = c;
        const k = [teclas & 0x7FFF, 0, 0, 0];
        for (const a of amigos.values()) k[a.kirby] = a.teclas;
        ultima = { n: c + 1, sorteio: m.r32(G.sorteio), k };
        escreveFila(m, ultima.n, k);
        manda(linhaBytes(ultima), true); est.mandados++;
      }
      if (q % 8 === 0) setaDoKnight(m);
      meu.runFrame([ultima.k[0] & 0x3FF]);
      return true;
    }

    // ---------- convidado ----------
    function volta() {
      if (modo !== "convidado") return;
      const mm = mundo && mundo.ram(0), eu = meu.ram(0);
      if (mm && eu) { poeMK(eu, 0, leMK(mm, kirbyMeu)); eu.w8(G.mkant, 1); }
      modo = "solo"; mundo = null; dono = NINGUEM; linhas = new Map(); saiuEm = agora();
      if (o.aviso) o.aviso("voltou");
    }
    async function recebeMundo(b) {
      const v = new DataView(b.buffer, b.byteOffset, b.byteLength), de = b[1], ep = v.getUint16(2, true);
      const donos = [b[4], b[5], b[6], b[7]], n = v.getUint32(8, true), ns = v.getUint32(12, true), nk = v.getUint32(16, true);
      const kirby = donos.indexOf(me);
      if (kirby < 1 || modo === "host") { if (modo === "convidado" && de === dono) volta(); return; }
      const vez = ++carregando;
      const save = b.slice(20, 20 + ns), keep = JSON.parse(new TextDecoder().decode(b.subarray(20 + ns, 20 + ns + nk)));
      const buf = await abreZip(b.slice(20 + ns + nk));
      const s = await o.novo(save);
      if (vez !== carregando) return;
      prepara(s);
      s.restore({ buf, keep });
      const m = s.ram(0);
      if (!m) return;
      m.w8(LOCAL, kirby);
      // a tela (fundo e câmera) segue o jogador guardado na tarefa de fundo (gUnk_02023354)
      const tar = m.r32(TELA), fl = m.r16(tar + 0x12), off = m.r16(tar + 6);
      m.w8(fl & 0x10 ? 0x02000000 + off * 4 : 0x03000000 + off, kirby);
      chama(m, G.redesenha, kirby);   // o cenário da minha sala (posso estar longe do host)
      sobe = 23; cores = 20;   // o painel e as cores dele depois que o cenário novo assentou (senão ele passa por cima)   // as cores do painel, depois que o cenário novo assentou (senão ele passa por cima delas)
      const era = modo;
      modo = "convidado"; mundo = s; dono = de; kirbyMeu = kirby; chegada = agora(); teclasMandadas = -1;
      for (const [chave, l] of linhas) if (l.ep !== ep || l.n <= n) linhas.delete(chave);
      cinza = ep; maior = n;
      for (const l of linhas.values()) maior = Math.max(maior, l.n);
      if (era !== "convidado" && o.aviso) o.aviso("entrou");
    }
    function mandaTeclas(teclas) {
      if (teclas === teclasMandadas && q % 10 !== 0) return;
      teclasMandadas = teclas;
      const b = new Uint8Array(6), v = new DataView(b.buffer);
      b[0] = TECLAS; b[1] = me; v.setUint16(2, teclas & 0x7FFF, true); v.setUint16(4, cinza, true);
      manda(b, true);
    }
    function umQuadro() {
      const m = mundo.ram(0), c = m.r32(G.conta), chave = cinza * 0x100000000 + c + 1, l = linhas.get(chave);
      if (!l) return false;
      if (l.n !== aplicadas) {
        aplicadas = l.n;
        if (m.r32(G.sorteio) !== l.sorteio && agora() - pediuEm > 3000) { pediuEm = agora(); est.desencontros++; manda(Uint8Array.of(PEDIR, me), true); }
        escreveFila(m, l.n, l.k);
      }
      // o painel montado pelo jogo, e o nome da rota no canto de baixo (o painel novo deixa o canto vazio)
      if (cores && !--cores) { chama(m, G.painel, 0); chama(m, NOME_ROTA, 0); }
      // e manda o jogo levar as cores para a tela (MAIN_FLAG_BG_PALETTE_SYNC_ENABLE), logo depois da chamada acima
      if (q % 8 === 0) setaDoKnight(m);
      if (sobe && !--sobe) w32(m, MAIN_FLAGS, (m.r32(MAIN_FLAGS) | 1) >>> 0);
      mundo.runFrame([l.k[0] & 0x3FF]);
      if (m.r32(G.conta) !== c) linhas.delete(chave);
      return true;
    }
    // folga: quantos quadros atrás do host eu fico. Com a rede variando, ficar colado faz faltar a próxima linha a toda
    // hora (engasga e depois corre). Cada falta aumenta a folga (até 12); 4 s sem faltar diminui (até 3)
    let folga = 3, semFaltar = 0;
    function quadroConvidado(teclas) {
      mandaTeclas(teclas);
      if (agora() - chegada > 6000) { volta(); return false; }
      if (!umQuadro()) { if (folga < 12) folga++; semFaltar = 0; return "espera"; }
      if (++semFaltar > 240 && folga > 3) { folga--; semFaltar = 0; }
      // atrasado: corre até ficar a 'folga' quadros do host
      for (let i = 0; i < 4 && maior - mundo.ram(0).r32(G.conta) > folga; i++) if (!umQuadro()) break;
      return true;
    }

    // ---------- comum ----------
    // antes de cada quadro de vídeo. true = já rodei (no motor()); false = rode o seu jogo solo normalmente;
    // "espera" = convidado sem a próxima linha: não rode nada agora
    function quadro(teclas) {
      q++;
      if (modo === "convidado") return quadroConvidado(teclas);
      const m = meu.ram(0);
      if (!m) return false;
      if (modo === "host") return quadroHost(teclas, m);
      const pronto = naFase(m) && m.r8(NHUM) === 1;
      m.w8(MK_JOGADORES, pronto ? 4 : m.r8(NHUM));   // nunca 0 em jogo: o meu Meta Knight some
      if (q % 30 === 0) manda(Uint8Array.of(AVISO, me, pronto ? 1 : 0, 0, minhaTinta(), meuMK()), true);
      // Shift (Meta Knight) sozinho: o gancho de cada quadro (mundo.py) troca na hora de apertar
      m.w8(G.mkbtn, teclas & 0x1000 ? 1 : 0); m.w8(COKEY, teclas & 0x2000 ? 1 : 0); m.w8(MAOKEY, teclas & 0x4000 ? 1 : 0);
      if (pronto && agora() - saiuEm > 3000)
        for (const [vaga, a] of vistos) if (a.pronto && !a.host && agora() - a.quando < 2000 && melhor(me, vaga)) { entra(vaga, a); break; }
      return false;
    }
    function recv(b) {
      if (!b || b.length < 2 || b[1] === me) return;
      const t = b[0], de = b[1], v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      if (t === AVISO) {
        const a = { pronto: !!b[2], host: !!b[3], tinta: b[4], mk: b.length > 5 ? b[5] & 7 : 0, quando: agora() };
        vistos.set(de, a);
        // o mundo já existe: quem mais estiver numa fase entra nele
        if (modo === "host" && a.pronto && !amigos.has(de) && amigos.size < 3) entra(de, a);
        // ele voltou para o jogo dele (recarregou, saiu do mundo): sai do meu
        else if (modo === "host" && amigos.has(de) && amigos.get(de).pronto) tira(de);
        else if (modo === "convidado" && de === dono) volta();
      } else if (t === TECLAS && b.length >= 6) {
        const a = amigos.get(de);
        if (!a) return;
        a.ouvi = agora();
        if (v.getUint16(4, true) === epoca) a.pronto = true;
        a.teclas = v.getUint16(2, true); est.recebidos++;
      } else if (t === PEDIR) { if (amigos.has(de)) { mudou = true; est.desencontros++; } }
      else if (t === LINHA && b.length >= 20) {
        if (modo === "host" || (dono !== NINGUEM && de !== dono)) return;
        const ep = v.getUint16(2, true), n = v.getUint32(4, true);
        linhas.set(ep * 0x100000000 + n, { ep, n, sorteio: v.getUint32(8, true), k: [0, 1, 2, 3].map(i => v.getUint16(12 + 2 * i, true)) });
        if (linhas.size > 1800) linhas.delete(linhas.keys().next().value);
        if (modo === "convidado" && ep === cinza) { chegada = agora(); maior = Math.max(maior, n); est.recebidos++; }
      } else if (t === MUNDO && b.length > 20) recebeMundo(b.slice()).catch((e) => { if (o.aviso) o.aviso("erro: " + (e && e.message || e)); });
      else if (t === FIM && de === dono) volta();
    }
    function saiu(vaga) {
      vistos.delete(vaga);
      if (modo === "host") tira(vaga);
      else if (modo === "convidado" && vaga === dono) volta();
    }
    function solta() {
      carregando++;
      if (modo === "host") acaba(meu.ram(0)); else volta();
      vistos.clear(); linhas = new Map(); dono = NINGUEM;
    }
    const junto = () => modo === "convidado" ? 1 : amigos.size;
    const resumo = () => ({ amigos: junto(), ativo: modo !== "solo" || naFase(meu.ram(0)) });
    function medidas() {
      const s = modo === "convidado" ? mundo : meu, m = s.ram(0);
      const sala = (k) => m ? m.r16(KIRBYS + k * KSZ + 0x60) : 0;
      const peers = {};
      if (modo === "host") for (const [vaga, a] of amigos) peers[vaga] = { slot: a.kirby, chegou: 60, sala: sala(a.kirby) };
      else if (modo === "convidado") peers[dono] = { slot: 0, chegou: est.recebidos, sala: sala(0) };
      const r = { ...est, ativo: modo !== "solo", modo, sala: sala(modo === "convidado" ? kirbyMeu : 0), peers };
      for (const k of Object.keys(est)) est[k] = 0;
      return r;
    }
    return { quadro, recv, saiu, solta, resumo, medidas, motor: () => modo === "convidado" ? mundo : meu,
             eu: (v) => { if (v !== me) { solta(); me = v; } }, modo: () => modo };
  }

  const api = { create, naFase };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.KirbyMundo = api;
})(typeof self !== "undefined" ? self : this);
