// Como saber se está jogando a fase no solo: valores em cada tela (abertura, título, demo, menus, fase, pausa)
const { abre } = require('./base.js');
const K0 = 0x02020EE0, TASKS = 0x030019F0;
(async () => {
  const W = await abre(1);
  let n = 0;
  const v = (rot) => { const m = W.ram(0); if (!m) return console.log(rot, '(sem ram)'); let kt = 0; const t = m.r32(K0 + 0xCC);
    const fns = []; for (let i = 0; i < 0x80; i++) { const f = m.r32(TASKS + i * 0x14 + 8); if (f >= 0x08000000 && f < 0x0A000000) fns.push(f.toString(16)); }
    console.log(rot.padEnd(14), 'q', W.f, 'multi', m.r8(0x03002558), 'D10', m.r32(0x0203AD10).toString(16), 'sala', m.r16(K0 + 0x60), 'st', m.r32(K0 + 0x78).toString(16), 'kirbys', m.r8(0x0203AD44), 'humanos', m.r8(0x0203AD30), 'task', t.toString(16), 'D4ff', m.r8(0x030035D4), 'main', m.r32(0x03002440).toString(16), 'tarefas', fns.length, fns.filter(f => f.startsWith('803') || f.startsWith('804')).slice(0, 8).join(','));
    W.shot('tela' + (n++) + '.png'); };
  W.play([[300, '']]); v('abertura');
  W.play([[900, '']]); v('título');
  W.play([[1500, '']]); v('demo?'); W.play([[900, '']]); v('demo2?');
  W.play([[6, 'START']]); W.play([[300, '']]); v('após start');
  W.play([[6, 'START']]); W.play([[300, '']]); v('menu1');
  for (let i = 0; i < 6; i++) { W.play([[6, 'A']]); W.play([[250, '']]); v('A' + i); }
  W.play([[600, '']]); v('fase');
  W.play([[6, 'START']]); W.play([[120, '']]); v('pausa');
})().catch(e => { console.error(e); process.exit(1); });
