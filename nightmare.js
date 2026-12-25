// Kirby: Nightmare in Dream Land: UM MUNDO SÓ (o do host), igual ao Amazing Mirror (kirbymundo.js). Todos tocam em
// "Jogar sozinho"; quando outro aparece no mesmo Wi-Fi e os dois estão jogando (no mapa ou numa fase), o de melhor
// prioridade (host) recarrega a sala dele com mais um jogador e manda uma cópia exata do jogo. Cada aparelho monta a sala
// com o SEU jogador local (câmera, vida, habilidade e pontos dele), como o multiplayer do próprio jogo faz. Os aparelhos
// rodam o MESMO jogo e só os botões viajam: inimigos, itens, portas e chefes são um só.
//  - O Nightmare guarda os jogadores em listas de 4: número de jogadores 0x030023AC, jogador local 0x03002360, botões
//    segurados 0x03000F98[i] e apertados 0x03001EB8[i] (0x08002B8C entrega, 1 vez por quadro do jogo). O próprio jogo
//    limita a distância entre os jogadores a ~1 tela (o multiplayer dele é assim).
//  - O Kirby novo nasce quando a sala é montada: o host põe a entrada da sala onde ele está e sai pela "porta" (0x03002438:
//    3 dentro de uma fase, 1 no mapa). A cópia vai ANTES de a sala recarregar, para cada um montá-la com o seu jogador.
//  - O host nunca espera ninguém. A cada quadro DO JOGO ele decide os botões dos 4 jogadores (uma LINHA) e manda.
//  - Quem entrou só roda um quadro quando a linha dele chegou (e corre para alcançar se atrasar).
//  - O quadro do jogo é contado pelo gancho (hack-fonte/nightmare/mundo.py): quadro que demora 2 de vídeo não desalinha.
//  - O jogo de quem entrou fica parado e guardado: o save dele não é tocado e, saindo, ele volta para onde estava.
//  - Cada linha leva uma soma das posições dos objetos do host; se a do convidado diferir, ele pede uma cópia nova.
// Testado: hack-fonte/nightmare/teste/site.js (simulador, 2 aparelhos com atraso).
(function (root) {
  "use strict";
  // gerado por hack-fonte/nightmare/embute.py a partir de mundo.json (não editar à mão)
  const G = /*MUNDO*/{"fila":33816320,"nfila":8,"conta":33816416,"ligada":33816420,"sorteio":33816424,"patches":[[8270080,[240,181,27,72,27,73,2,104,10,96,66,104,74,96,0,240,67,248,25,76,37,104,1,53,37,96,24,72,0,33,32,34,3,104,201,24,75,1,201,24,144,48,1,58,248,209,20,72,1,96,20,72,0,104,0,40,22,208,7,32,40,64,12,33,72,67,17,73,68,24,32,104,168,66,13,209,0,38,112,0,33,24,138,136,13,75,27,90,13,79,58,82,154,67,13,79,58,82,1,54,4,46,242,219,240,188,1,188,0,71,192,70,152,15,0,3,108,255,3,2,96,255,3,2,216,39,0,3,104,255,3,2,100,255,3,2,0,255,3,2,108,255,3,2,152,15,0,3,184,30,0,3,240,181,71,70,128,180,129,176,0,75,24,71,149,43,0,8]],[11148,[0,75,24,71,1,49,126,8]],[171556,[3,72,1,104,66,104,3,72,1,96,66,96,112,71,192,70,40,86,0,3,248,85,0,3]]]}/*FIM*/;

  const NJOG = 0x030023AC, LOCAL = 0x03002360, CABO = 0x0300243C, MODO = 0x030023D8, SAI = 0x03002438;
  const OBJ = 0x03002790, OSZ = 0x90, VIDAS = 0x02007D48, VIDA = 0x02005588, HAB = 0x02004B50;
  const ENTRA_X = 0x020055E0, ENTRA_Y = 0x0200AEF0, MUNDO_N = 0x0300238C, FASE_N = 0x030023EC, SALA_N = 0x03002468;
  const MAPA = 5, FASE = 8;   // modos do jogo em que se anda: o mapa das portas e dentro de uma fase
  const AVISO = 20, MUNDO = 22, LINHA = 23, TECLAS = 24, PEDIR = 25, FIM = 26;
  const NINGUEM = 255;
  const w32 = (m, a, v) => { m.w16(a, v & 0xFFFF); m.w16(a + 2, (v >>> 16) & 0xFFFF); };
  const agora = () => performance.now();

  // é o Nightmare in Dream Land (USA)? (código do jogo no cabeçalho)
  function supports(rom) {
    return !!rom && rom.length > 0xB0 && String.fromCharCode(...rom.subarray(0xAC, 0xB0)) === "A7KE" && !!G;
  }
  // andando no mapa ou numa fase, sem porta/pausa em andamento, com o meu Kirby vivo (não menu, título ou cabo do jogo)
  const naFase = (m) => !!m && m.r8(CABO) < 2 && (m.r16(MODO) === MAPA || m.r16(MODO) === FASE) && m.r8(SAI) === 0 &&
    m.r8(NJOG) >= 1 && m.r16(VIDA + 2 * m.r8(LOCAL)) !== 0;
  // ainda é uma partida (as trocas de sala e de fase passam por outros modos por alguns instantes)
  const emJogo = (m) => !!m && m.r8(CABO) < 2 && m.r16(MODO) >= MAPA && m.r16(MODO) !== 0x16 && m.r8(NJOG) >= 1;

  async function passa(bytes, Fluxo) {
    const s = new Blob([bytes]).stream().pipeThrough(new Fluxo("deflate-raw"));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  const comprime = (b) => passa(b, CompressionStream), abreZip = (b) => passa(b, DecompressionStream);

  // o gancho tem que estar na ROM do meu motor e na do convidado (a ROM não vai na cópia)
  function prepara(s) { for (const [off, bytes] of G.patches) s.romWrite(off, new Uint8Array(bytes)); }

  // monta a sala de novo com os jogadores de agora, todos onde eu (Kirby 0) estou: a porta da própria sala
  function recarrega(m) {
    const modo = m.r16(MODO);
    m.w16(ENTRA_X, m.r16(OBJ + 0x48)); m.w16(ENTRA_Y, m.r16(OBJ + 0x4A));
    m.w8(0x02006170, 1); m.w8(0x0200AF00, m.r8(0x02007D64)); m.w8(0x020069F0, m.r8(0x02007D64));
    m.w8(SAI, modo === FASE ? 3 : 1);
  }

  // o = { motor: meu motor, novo: async (save) => outro motor igual ao do host, saveInicial, me, send(bytes, confiavel),
  //       prio: () => lista de prioridades por vaga (menor = host), aviso(texto) }
  function create(o) {
    const meu = o.motor;
    let me = o.me | 0, q = 0;
    prepara(meu);
    const vistos = new Map();     // vaga -> último aviso dele
    const amigos = new Map();     // (host) vaga -> {kirby, teclas, ouvi, pronto}
    let modo = "solo";            // "solo" | "host" | "convidado"
    let epoca = (Math.random() * 60000) | 0;
    // host
    let linhaFeita = -1, ultima = null, mudou = false, mandando = false, fora = 0, tirar = false;
    // convidado
    let mundo = null, dono = NINGUEM, kirbyMeu = 0, linhas = new Map(), maior = 0, chegada = 0, pediuEm = 0, carregando = 0, cinza = 0;
    let saiuEm = -1e9, teclasMandadas = -1, aplicadas = 0;
    const est = { mandados: 0, recebidos: 0, copias: 0, desencontros: 0, esperas: 0 };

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
      const e = G.fila + (n % G.nfila) * 12;
      w32(m, e, n);
      for (let i = 0; i < 4; i++) m.w16(e + 4 + 2 * i, k[i] & 0x3FF);
    }
    // os jogadores são 0..n-1: quem entra ou sai muda a conta; a sala é montada de novo e todos recebem uma cópia nova
    function arruma(m) {
      let i = 1;
      for (const a of amigos.values()) {
        a.kirby = i++;
        if (!a.vivo) {   // chega com as vidas do host e a vida cheia, sem habilidade. Vida 0 = o jogo enche ao montar a sala,
          a.vivo = true;  // mas conta como recomeço e tira 1 vida: por isso uma a mais
          m.w16(VIDAS + 2 * a.kirby, Math.min(99, m.r16(VIDAS) + 1));
          m.w16(VIDA + 2 * a.kirby, 0); m.w16(HAB + 2 * a.kirby, 0);
        }
      }
      m.w8(NJOG, i);
      mudou = true;
    }
    function acaba(m, recarregar) {
      if (m) { w32(m, G.ligada, 0); m.w8(NJOG, 1); }
      amigos.clear(); modo = "solo"; linhaFeita = -1; ultima = null; mudou = false; fora = 0;
      tirar = !!recarregar;   // o Kirby de quem saiu ainda está na sala: some na próxima montagem
    }
    function entra(vaga) {
      const m = meu.ram(0);
      if (modo === "solo") { modo = "host"; linhaFeita = -1; ultima = null; w32(m, G.ligada, 1); }
      amigos.set(vaga, { kirby: 0, teclas: 0, ouvi: agora(), pronto: false, vivo: false });
      arruma(m);
    }
    function tira(vaga) {
      const a = amigos.get(vaga);
      if (!a) return;
      amigos.delete(vaga);
      const m = meu.ram(0);
      // os de depois dele descem uma vaga: as vidas e a vida deles vão junto
      for (const b of amigos.values()) if (b.kirby > a.kirby) {
        for (const lista of [VIDAS, VIDA, HAB]) m.w16(lista + 2 * (b.kirby - 1), m.r16(lista + 2 * b.kirby));
      }
      if (!amigos.size) acaba(m, true); else arruma(m);
    }
    async function copia(m) {
      mandando = true; mudou = false;
      epoca = (epoca + 1) & 0xFFFF;
      recarrega(m);   // a cópia leva a sala para montar: cada aparelho monta com o seu jogador local
      const n = m.r32(G.conta);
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
      for (const [vaga, a] of [...amigos]) if (agora() - a.ouvi > (a.pronto ? 5000 : 30000)) tira(vaga);
      if (modo !== "host") return false;
      if (emJogo(m)) fora = 0;
      else if (++fora > 600) {   // fui para o título/menu: o mundo acabou
        manda(Uint8Array.of(FIM, me), true); acaba(m, false); return false;
      }
      // só monta a sala de novo com tudo parado (sem porta, pausa ou troca de fase em andamento)
      if (mudou && !mandando && naFase(m)) copia(m);
      const c = m.r32(G.conta);
      if (c !== linhaFeita) {
        linhaFeita = c;
        const k = [teclas & 0x3FF, 0, 0, 0];
        for (const a of amigos.values()) k[a.kirby] = a.teclas & 0x3FF;
        ultima = { n: c + 1, sorteio: m.r32(G.sorteio), k };
        escreveFila(m, ultima.n, k);
        manda(linhaBytes(ultima), true); est.mandados++;
      }
      meu.runFrame([ultima.k[0]]);
      return true;
    }

    // ---------- convidado ----------
    function volta() {
      if (modo !== "convidado") return;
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
      m.w8(LOCAL, kirby);   // a sala vai ser montada no próximo quadro: com a câmera, a vida e o painel do meu Kirby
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
      b[0] = TECLAS; b[1] = me; v.setUint16(2, teclas & 0x3FF, true); v.setUint16(4, cinza, true);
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
      mundo.runFrame([l.k[0]]);
      if (m.r32(G.conta) !== c) linhas.delete(chave);
      return true;
    }
    // folga: quantos quadros atrás do host eu fico. Com a rede variando, ficar colado faz faltar a próxima linha a toda
    // hora (engasga e depois corre). Cada falta aumenta a folga (até 12); 4 s sem faltar diminui (até 3)
    let folga = 3, semFaltar = 0;
    function quadroConvidado(teclas) {
      mandaTeclas(teclas);
      if (agora() - chegada > 6000) { volta(); return false; }
      if (!umQuadro()) { if (folga < 12) folga++; semFaltar = 0; est.esperas++; return "espera"; }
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
      // sozinho de novo depois de um amigo sair: o Kirby dele some quando der para montar a sala
      if (tirar && naFase(m)) { tirar = false; if (m.r8(NJOG) === 1) recarrega(m); }
      const pronto = naFase(m) && m.r8(NJOG) === 1 && m.r8(LOCAL) === 0 && !tirar;
      if (q % 30 === 0) manda(Uint8Array.of(AVISO, me, pronto ? 1 : 0, 0, 0), true);
      if (pronto && agora() - saiuEm > 3000)
        for (const [vaga, a] of vistos) if (a.pronto && !a.host && agora() - a.quando < 2000 && melhor(me, vaga)) { entra(vaga); break; }
      return false;
    }
    function recv(b) {
      if (!b || b.length < 2 || b[1] === me) return;
      const t = b[0], de = b[1], v = new DataView(b.buffer, b.byteOffset, b.byteLength);
      if (t === AVISO) {
        const a = { pronto: !!b[2], host: !!b[3], quando: agora() };
        vistos.set(de, a);
        // o mundo já existe: quem mais estiver jogando entra nele (o jogo tem 4 jogadores)
        if (modo === "host" && a.pronto && !amigos.has(de) && amigos.size < 3) entra(de);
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
      if (modo === "host") acaba(meu.ram(0), true); else volta();
      vistos.clear(); linhas = new Map(); dono = NINGUEM;
    }
    const junto = () => modo === "convidado" ? 1 : amigos.size;
    const resumo = () => ({ amigos: junto(), ativo: modo !== "solo" || naFase(meu.ram(0)) });
    function medidas() {
      const s = modo === "convidado" ? mundo : meu, m = s.ram(0);
      const sala = m ? m.r8(MUNDO_N) * 1000 + m.r8(FASE_N) * 100 + m.r8(SALA_N) : 0;
      const peers = {};
      if (modo === "host") for (const [vaga, a] of amigos) peers[vaga] = { slot: a.kirby, chegou: 60, sala };
      else if (modo === "convidado") peers[dono] = { slot: 0, chegou: est.recebidos, sala };
      const r = { ...est, ativo: modo !== "solo", modo, sala, peers, folga };
      for (const k of Object.keys(est)) est[k] = 0;
      return r;
    }
    return { quadro, recv, saiu, solta, resumo, medidas, motor: () => modo === "convidado" ? mundo : meu,
             eu: (v) => { if (v !== me) { solta(); me = v; } }, modo: () => modo, kirby: () => kirbyMeu };
  }

  const api = { create, naFase, supports };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.KirbyNightmare = api;
})(typeof self !== "undefined" ? self : this);
