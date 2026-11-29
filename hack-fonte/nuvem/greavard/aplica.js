// Aplica na ROM os mesmos ajustes do Quetzal que o game.js faz na partida (para testar fora do navegador).
// Uso: node aplica.js ROM_ENTRADA ROM_SAIDA [game.js]
const fs = require("fs"), path = require("path"), vm = require("vm");
const js = fs.readFileSync(process.argv[4] || path.join(__dirname, "../../../game.js"), "utf8");
const ini = js.indexOf("const QZ_TIPOS"), fim = js.indexOf("function romGameCode");
const ctx = { atob, btoa, Uint8Array, DataView }; vm.createContext(ctx);
vm.runInContext(js.slice(ini, fim) + ";this.f={quetzalTipos,quetzalMato,quetzalBarco,quetzalFlutua,quetzalOndas,quetzalNuvem};", ctx);
const rom = new Uint8Array(fs.readFileSync(process.argv[2]));
const r = ["quetzalTipos", "quetzalMato", "quetzalBarco", "quetzalFlutua", "quetzalOndas", "quetzalNuvem"].map(n => n + "=" + ctx.f[n](rom));
fs.writeFileSync(process.argv[3], rom);
console.log(r.join(" "));
