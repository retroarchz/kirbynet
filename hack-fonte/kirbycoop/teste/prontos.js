// prontos do Amazing Mirror como o site usa (game.js, com localStorage de mentira): "Todas as cores" ligado por padrão
const fs = require('fs');
const f = fs.readFileSync(__dirname + '/../../../game.js', 'utf8');
const ini = f.indexOf('const AM_MK_ESPECIAL'), fim = f.indexOf('function cheatPresetsRender');
const amCol = f.slice(f.indexOf('// Amazing Mirror: as alterações'), f.indexOf('const CheatPresets'));
const ls = new Map(JSON.parse(process.env.LS || '[]'));
const localStorage = { getItem: (k) => ls.has(k) ? ls.get(k) : null, setItem: (k, v) => ls.set(k, v) };
const { CheatPresets, Cheats } = new Function('localStorage', f.slice(ini, fim) + '\nreturn { CheatPresets, Cheats };')(localStorage);
Cheats.game = 'B8KE';
const sv = new Uint8Array(Buffer.from(JSON.parse(fs.readFileSync(__dirname + '/nuvem/sandro2.json')).d, 'base64'));
const rom = new Uint8Array(fs.readFileSync(__dirname + '/../../../roms/Kirby & The Amazing Mirror (USA).gba'));
const novo = CheatPresets.apply([sv]), r = CheatPresets.applyRom(rom);
console.log('ligados:', JSON.stringify(CheatPresets.on()), '| save mudou?', !!novo, '| rom mudou', r);
if (novo) for (const b of [0, 0x628, 0xc50]) console.log(' bloco', b.toString(16), Buffer.from(novo[0].slice(b + 0x30E, b + 0x320)).toString('hex'));
