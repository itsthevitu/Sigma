// Gravação de arquivos .DBF (dBase III) — um arquivo por tabela, abre no Excel, LibreOffice, Access e programas de contabilidade.
const fs = require('fs');

const latin1 = s => Buffer.from(String(s).replace(/[^\x00-\xFF]/g, '?'), 'latin1');
const decimais = v => { const m = /\.(\d+)/.exec(String(v)); return m ? m[1].length : 0; };

function nomeCampo(col, usados) {
  let n = col.toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 10) || 'CAMPO';
  for (let i = 1; usados.has(n); i++) { const suf = String(i); n = n.slice(0, 10 - suf.length) + suf; }
  usados.add(n);
  return n;
}

function definirCampo(col, linhas, usados) {
  const vs = linhas.map(l => l[col]).filter(v => v != null && v !== '');
  const base = { col, nome: nomeCampo(col, usados) };
  if (vs.length && vs.every(v => typeof v === 'number')) {
    const dec = Math.min(4, Math.max(...vs.map(decimais)));
    const inteiro = Math.max(...vs.map(v => String(Math.trunc(Math.abs(v))).length + (v < 0 ? 1 : 0)));
    return { ...base, tipo: 'N', dec, len: Math.min(18, Math.max(1, inteiro + (dec ? dec + 1 : 0))) };
  }
  if (vs.length && vs.every(v => /^\d{4}-\d{2}-\d{2}$/.test(String(v)))) return { ...base, tipo: 'D', len: 8, dec: 0 };
  return { ...base, tipo: 'C', dec: 0, len: Math.min(254, Math.max(1, ...vs.map(v => latin1(v).length))) };
}

function valorCampo(c, v) {
  const vazio = Buffer.alloc(c.len, 0x20);
  if (v == null || v === '') return vazio;
  if (c.tipo === 'N') return Buffer.from(Number(v).toFixed(c.dec).padStart(c.len, ' ').slice(-c.len), 'latin1');
  if (c.tipo === 'D') return Buffer.from(String(v).slice(0, 10).replace(/-/g, ''), 'latin1');
  const b = latin1(v).subarray(0, c.len);
  return Buffer.concat([b, Buffer.alloc(c.len - b.length, 0x20)]);
}

function escreverDbf(arquivo, colunas, linhas) {
  const usados = new Set();
  const campos = colunas.map(c => definirCampo(c, linhas, usados));
  const tamReg = 1 + campos.reduce((s, c) => s + c.len, 0);
  const tamCab = 32 + 32 * campos.length + 1;
  const cab = Buffer.alloc(tamCab, 0);
  const hoje = new Date();
  cab[0] = 0x03;
  cab[1] = hoje.getFullYear() - 1900; cab[2] = hoje.getMonth() + 1; cab[3] = hoje.getDate();
  cab.writeUInt32LE(linhas.length, 4);
  cab.writeUInt16LE(tamCab, 8);
  cab.writeUInt16LE(tamReg, 10);
  cab[29] = 0x03; // página de código Windows ANSI (acentos do português)
  campos.forEach((c, i) => {
    const o = 32 + 32 * i;
    cab.write(c.nome, o, 'latin1');
    cab[o + 11] = c.tipo.charCodeAt(0);
    cab[o + 16] = c.len;
    cab[o + 17] = c.dec;
  });
  cab[tamCab - 1] = 0x0D;
  const partes = [cab];
  for (const l of linhas) partes.push(Buffer.from([0x20]), ...campos.map(c => valorCampo(c, l[c.col])));
  partes.push(Buffer.from([0x1A]));
  fs.writeFileSync(arquivo, Buffer.concat(partes));
}

module.exports = { escreverDbf };
