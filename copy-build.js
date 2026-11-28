// Executado após "npm run build": copia o instalador gerado para a pasta "setup".
// É o arquivo que você anexa à Release do GitHub.
const fs = require('fs');
const path = require('path');

const origem = path.join(__dirname, 'build_temp');
const destino = path.join(__dirname, 'setup');
const instaladores = fs.existsSync(origem) ? fs.readdirSync(origem).filter(f => /\.exe$/i.test(f) && !/blockmap|unpacked/i.test(f)) : [];
if (!instaladores.length) { console.error('Nenhum instalador encontrado em build_temp.'); process.exit(1); }
fs.mkdirSync(destino, { recursive: true });
for (const f of instaladores) { fs.copyFileSync(path.join(origem, f), path.join(destino, f)); console.log(`Instalador pronto: setup/${f}`); }
