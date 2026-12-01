// Dados do Sigma — roda no processo principal do Electron.
// Dois jeitos de guardar: "local" (arquivo neste computador, sem instalar nada) ou "mysql" (servidor de banco de dados).
// O resto do sistema usa só q() e tx(); a diferença entre os dois fica escondida aqui.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let mysql = null, mysqlCore = null;
function carregarMysql() {
  if (!mysql) { mysql = require('mysql2/promise'); mysqlCore = require('mysql2'); }
}

// ---------------------------------------------------------------- preferências (por usuário do Windows)
const arquivoPref = () => path.join(app.getPath('userData'), 'preferencias.json');
function lerPref() { try { return JSON.parse(fs.readFileSync(arquivoPref(), 'utf8')); } catch (_) { return {}; } }
function gravarPref(p) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(arquivoPref(), JSON.stringify({ ...lerPref(), ...p }, null, 2));
}
const modoPreferido = () => (lerPref().armazenamento === 'mysql' ? 'mysql' : 'local');
const definirModo = m => gravarPref({ armazenamento: m === 'mysql' ? 'mysql' : 'local' });

// ---------------------------------------------------------------- .env (conexão MySQL e GitHub)
function candidatosEnv() {
  const lista = [];
  if (app.isPackaged) lista.push(path.join(path.dirname(app.getPath('exe')), '.env'));
  lista.push(path.join(__dirname, '..', '.env'));
  return lista;
}
const caminhoEnv = () => { const c = candidatosEnv(); return c.find(p => fs.existsSync(p)) || c[0]; };

function lerEnvArquivo() {
  const vars = {};
  try {
    fs.readFileSync(caminhoEnv(), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).forEach(linha => {
      const m = linha.match(/^\s*([\w.-]+)\s*=\s*(.*?)\s*$/);
      if (!m || linha.trim().startsWith('#')) return;
      let v = m[2];
      if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
      vars[m[1]] = v;
    });
  } catch (_) { /* sem .env: usa padrões */ }
  return vars;
}
const cfg = () => ({ ...process.env, ...lerEnvArquivo() });

function salvarEnv(novos) {
  const arquivo = caminhoEnv();
  let linhas = [];
  try { linhas = fs.readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/); } catch (_) {}
  const pendentes = { ...novos };
  linhas = linhas.map(l => {
    const m = l.match(/^\s*([\w.-]+)\s*=/);
    if (m && !l.trim().startsWith('#') && m[1] in pendentes) { const v = pendentes[m[1]]; delete pendentes[m[1]]; return `${m[1]}=${v}`; }
    return l;
  });
  Object.entries(pendentes).forEach(([k, v]) => linhas.push(`${k}=${v}`));
  try {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true });
    fs.writeFileSync(arquivo, linhas.join('\r\n').replace(/\s+$/, '') + '\r\n', 'utf8');
  } catch (e) {
    if (e.code === 'EACCES' || e.code === 'EPERM') throw new Error(`Sem permissão para gravar ${arquivo}. Reinstale o programa ou libere escrita nessa pasta.`);
    throw e;
  }
}

// ---------------------------------------------------------------- estado da conexão
let atual = 'local';   // modo em uso
let pool = null;       // MySQL
let sqlite = null;     // local
let ultimoErro = null;

function opcoes() {
  const c = cfg();
  const o = {
    host: c.DB_HOST || 'localhost', port: Number(c.DB_PORT) || 3306, user: c.DB_USER || 'root',
    password: c.DB_PASSWORD || '', database: c.DB_NAME || 'sigma', charset: 'utf8mb4',
    dateStrings: true, decimalNumbers: true, connectTimeout: 10000
  };
  if (/^(1|true|sim|yes)$/i.test(c.DB_SSL || '')) o.ssl = { rejectUnauthorized: false };
  return o;
}

function traduzirErroDB(e) {
  const c = e && e.code, m = (e && e.message) || String(e);
  if (c === 'ECONNREFUSED') return 'Não foi possível conectar ao servidor MySQL (conexão recusada). Verifique o endereço, a porta e se o MySQL está ligado.';
  if (c === 'ENOTFOUND') return 'Endereço do servidor MySQL não encontrado. Confira o campo "Servidor".';
  if (c === 'ETIMEDOUT' || c === 'PROTOCOL_CONNECTION_LOST') return 'O servidor MySQL demorou demais para responder.';
  if (c === 'ER_ACCESS_DENIED_ERROR') return 'Usuário ou senha do MySQL incorretos.';
  if (c === 'ER_DBACCESS_DENIED_ERROR') return 'O usuário do MySQL não tem acesso a este banco de dados.';
  if (c === 'ER_DUP_ENTRY' || /UNIQUE constraint failed/i.test(m)) return 'Já existe um registro com esse valor (código, nome ou usuário repetido).';
  return m;
}

async function desconectar() {
  if (pool) { try { await pool.end(); } catch (_) {} pool = null; }
  if (sqlite) { try { sqlite.close(); } catch (_) {} sqlite = null; }
}

// ---------------------------------------------------------------- tabelas
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS usuarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usuario VARCHAR(60) NOT NULL UNIQUE,
    nome VARCHAR(120) NOT NULL,
    senha VARCHAR(255) NOT NULL,
    perfil VARCHAR(20) NOT NULL DEFAULT 'operador',
    ativo TINYINT(1) NOT NULL DEFAULT 1,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS configuracoes (
    chave VARCHAR(40) PRIMARY KEY,
    valor MEDIUMTEXT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS parceiros (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tipo VARCHAR(12) NOT NULL,
    nome VARCHAR(150) NOT NULL,
    documento VARCHAR(20) NULL,
    telefone VARCHAR(30) NULL,
    email VARCHAR(120) NULL,
    endereco VARCHAR(200) NULL,
    cidade VARCHAR(80) NULL,
    uf CHAR(2) NULL,
    obs VARCHAR(500) NULL,
    ativo TINYINT(1) NOT NULL DEFAULT 1,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_tipo_nome (tipo, nome)
  )`,
  `CREATE TABLE IF NOT EXISTS produtos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    codigo VARCHAR(40) NOT NULL UNIQUE,
    nome VARCHAR(150) NOT NULL,
    tipo VARCHAR(20) NOT NULL,
    unidade VARCHAR(8) NOT NULL DEFAULT 'un',
    custo_medio DECIMAL(14,4) NOT NULL DEFAULT 0,
    preco_venda DECIMAL(14,2) NOT NULL DEFAULT 0,
    estoque DECIMAL(14,3) NOT NULL DEFAULT 0,
    estoque_minimo DECIMAL(14,3) NOT NULL DEFAULT 0,
    extras TEXT NULL,
    ativo TINYINT(1) NOT NULL DEFAULT 1,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_tipo (tipo), INDEX idx_nome (nome)
  )`,
  `CREATE TABLE IF NOT EXISTS receitas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    produto_id INT NOT NULL,
    insumo_id INT NOT NULL,
    quantidade DECIMAL(14,4) NOT NULL,
    UNIQUE KEY uk_receita (produto_id, insumo_id)
  )`,
  `CREATE TABLE IF NOT EXISTS movimentacoes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    produto_id INT NOT NULL,
    tipo VARCHAR(10) NOT NULL,
    origem VARCHAR(24) NOT NULL,
    quantidade DECIMAL(14,3) NOT NULL,
    custo_unit DECIMAL(14,4) NOT NULL DEFAULT 0,
    saldo_apos DECIMAL(14,3) NOT NULL,
    doc_tipo VARCHAR(16) NULL,
    doc_id INT NULL,
    estornada TINYINT(1) NOT NULL DEFAULT 0,
    usuario_id INT NULL,
    obs VARCHAR(250) NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_prod (produto_id, criado_em), INDEX idx_doc (doc_tipo, doc_id), INDEX idx_data (criado_em)
  )`,
  `CREATE TABLE IF NOT EXISTS compras (
    id INT AUTO_INCREMENT PRIMARY KEY,
    fornecedor_id INT NULL,
    total DECIMAL(14,2) NOT NULL,
    forma VARCHAR(20) NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'ativa',
    obs VARCHAR(250) NULL,
    usuario_id INT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_data (criado_em)
  )`,
  `CREATE TABLE IF NOT EXISTS compra_itens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    compra_id INT NOT NULL,
    produto_id INT NOT NULL,
    quantidade DECIMAL(14,3) NOT NULL,
    custo_unit DECIMAL(14,4) NOT NULL,
    INDEX idx_compra (compra_id)
  )`,
  `CREATE TABLE IF NOT EXISTS vendas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    cliente_id INT NULL,
    subtotal DECIMAL(14,2) NOT NULL,
    desconto DECIMAL(14,2) NOT NULL DEFAULT 0,
    acrescimo DECIMAL(14,2) NOT NULL DEFAULT 0,
    total DECIMAL(14,2) NOT NULL,
    forma VARCHAR(20) NOT NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'ativa',
    obs VARCHAR(250) NULL,
    extras TEXT NULL,
    entrega DATE NULL,
    entregue TINYINT(1) NOT NULL DEFAULT 0,
    usuario_id INT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_data (criado_em), INDEX idx_cliente (cliente_id)
  )`,
  `CREATE TABLE IF NOT EXISTS venda_itens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    venda_id INT NOT NULL,
    produto_id INT NOT NULL,
    quantidade DECIMAL(14,3) NOT NULL,
    preco_unit DECIMAL(14,2) NOT NULL,
    custo_unit DECIMAL(14,4) NOT NULL DEFAULT 0,
    INDEX idx_venda (venda_id)
  )`,
  `CREATE TABLE IF NOT EXISTS venda_pagamentos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    venda_id INT NOT NULL,
    forma VARCHAR(20) NOT NULL,
    valor DECIMAL(14,2) NOT NULL,
    detalhe VARCHAR(200) NULL,
    INDEX idx_venda (venda_id)
  )`,
  `CREATE TABLE IF NOT EXISTS producoes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    produto_id INT NOT NULL,
    quantidade DECIMAL(14,3) NOT NULL,
    custo_total DECIMAL(14,2) NOT NULL DEFAULT 0,
    status VARCHAR(12) NOT NULL DEFAULT 'concluida',
    obs VARCHAR(250) NULL,
    usuario_id INT NULL,
    criado_em DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_data (criado_em)
  )`,
  `CREATE TABLE IF NOT EXISTS lancamentos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    tipo VARCHAR(10) NOT NULL,
    descricao VARCHAR(200) NOT NULL,
    categoria VARCHAR(40) NULL,
    valor DECIMAL(14,2) NOT NULL,
    vencimento DATE NOT NULL,
    pago_em DATE NULL,
    forma VARCHAR(20) NULL,
    status VARCHAR(12) NOT NULL DEFAULT 'aberto',
    parceiro_id INT NULL,
    doc_tipo VARCHAR(16) NULL,
    doc_id INT NULL,
    usuario_id INT NULL,
    criado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_status (tipo, status, vencimento), INDEX idx_doc (doc_tipo, doc_id), INDEX idx_pago (pago_em)
  )`
];
const TABELAS = ['usuarios', 'configuracoes', 'parceiros', 'produtos', 'receitas', 'movimentacoes', 'compras', 'compra_itens',
  'vendas', 'venda_itens', 'venda_pagamentos', 'producoes', 'lancamentos'];

// colunas acrescentadas depois: bancos criados por versões anteriores recebem aqui
const COLUNAS_NOVAS = [
  ['produtos', 'extras', 'TEXT NULL'], ['vendas', 'extras', 'TEXT NULL'],
  ['vendas', 'acrescimo', 'DECIMAL(14,2) NOT NULL DEFAULT 0'], ['lancamentos', 'categoria', 'VARCHAR(40) NULL'],
  ['vendas', 'entrega', 'DATE NULL'], ['vendas', 'entregue', 'TINYINT(1) NOT NULL DEFAULT 0']
];

// Converte o esquema escrito para MySQL no formato do SQLite
function esquemaLocal() {
  const saida = [];
  for (const sql of SCHEMA) {
    const tabela = /CREATE TABLE IF NOT EXISTS (\w+)/.exec(sql)[1];
    const indices = [];
    const s = sql
      .replace(/INT AUTO_INCREMENT PRIMARY KEY/g, 'INTEGER PRIMARY KEY AUTOINCREMENT')
      .replace(/,\s*INDEX (\w+) \(([^)]*)\)/g, (_m, n, c) => { indices.push([n, c]); return ''; })
      .replace(/,\s*UNIQUE KEY (\w+) \(([^)]*)\)/g, (_m, _n, c) => `, UNIQUE (${c})`)
      .replace(/TIMESTAMP DEFAULT CURRENT_TIMESTAMP/g, "TEXT DEFAULT (datetime('now','localtime'))")
      .replace(/DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP/g, "TEXT NOT NULL DEFAULT (datetime('now','localtime'))");
    saida.push(s);
    indices.forEach(([n, c]) => saida.push(`CREATE INDEX IF NOT EXISTS ${tabela}_${n} ON ${tabela} (${c})`));
  }
  return saida;
}

// ---------------------------------------------------------------- modo local (SQLite)
const arquivoLocal = () => path.join(app.getPath('userData'), 'dados', 'sigma.db');

function abrirLocal() {
  let DatabaseSync;
  try { ({ DatabaseSync } = require('node:sqlite')); }
  catch (_) { throw new Error('Guardar neste computador não está disponível nesta versão do programa. Use o banco de dados MySQL.'); }
  fs.mkdirSync(path.dirname(arquivoLocal()), { recursive: true });
  sqlite = new DatabaseSync(arquivoLocal());
}

// MySQL → SQLite: só as diferenças que o sistema usa
function paraSqlite(sql, params) {
  const s = sql
    .replace(/DATE_SUB\(CURDATE\(\),\s*INTERVAL (\d+) DAY\)/g, "date('now','localtime','-$1 day')")
    .replace(/DATE_ADD\(CURDATE\(\),\s*INTERVAL (\d+) DAY\)/g, "date('now','localtime','+$1 day')")
    .replace(/DATEDIFF\(CURDATE\(\),\s*([\w.]+)\)/g, "CAST(julianday(date('now','localtime')) - julianday($1) AS INTEGER)")
    .replace(/CURDATE\(\)/g, "date('now','localtime')")
    .replace(/\s+FOR UPDATE/g, '')
    .replace(/LIKE \?/g, "LIKE ? ESCAPE '\\'");
  // listas (IN (?)) viram vários "?"
  const valores = [];
  let i = 0;
  const final = s.replace(/\?/g, () => {
    const p = params[i++];
    if (Array.isArray(p)) { p.forEach(x => valores.push(x)); return p.map(() => '?').join(','); }
    valores.push(p);
    return '?';
  }).trim();
  return [final, valores.map(v => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v))];
}

function executarLocal(sql, params = []) {
  if (!sqlite) throw new Error(ultimoErro || 'Sem acesso aos dados.');
  const [s, p] = paraSqlite(sql, params);
  const st = sqlite.prepare(s);
  if (/^\s*(SELECT|WITH|PRAGMA)/i.test(s)) return [st.all(...p).map(l => ({ ...l }))];
  const r = st.run(...p);
  return [{ insertId: Number(r.lastInsertRowid), affectedRows: Number(r.changes) }];
}

// uma operação por vez no modo local: transações não se misturam
let cauda = Promise.resolve();
function exclusivo(fn) { const r = cauda.then(fn); cauda = r.catch(() => {}); return r; }

// ---------------------------------------------------------------- conexão
async function migrar(exec) {
  for (const [t, c, ddl] of COLUNAS_NOVAS) {
    try { await exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${ddl}`); } catch (_) { /* já existe */ }
  }
}

async function conectar() {
  await desconectar();
  atual = modoPreferido();
  try {
    if (atual === 'local') {
      abrirLocal();
      for (const s of esquemaLocal()) sqlite.exec(s);
      await migrar(async s => sqlite.exec(s));
    } else {
      carregarMysql();
      const o = opcoes();
      if (!/^[\w$]+$/.test(o.database)) throw new Error('Nome do banco inválido (use letras, números e _).');
      try { // cria o banco se não existir
        const tmp = await mysql.createConnection({ ...o, database: undefined });
        await tmp.query(`CREATE DATABASE IF NOT EXISTS \`${o.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
        await tmp.end();
      } catch (_) {}
      pool = mysql.createPool({ ...o, waitForConnections: true, connectionLimit: 6 });
      pool.pool.on('connection', c => c.query("SET time_zone = '-03:00'"));
      await pool.query('SELECT 1');
      for (const sql of SCHEMA) await pool.query(sql + ' CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
      await migrar(s => pool.query(s));
      try { await pool.query('ALTER TABLE configuracoes MODIFY valor MEDIUMTEXT NULL'); } catch (_) {} // bancos antigos: espaço para a logo da empresa
    }
    ultimoErro = null;
  } catch (e) {
    ultimoErro = traduzirErroDB(e);
    await desconectar();
    throw new Error(ultimoErro);
  }
}

async function testar(vars) {
  carregarMysql();
  const base = opcoes();
  const o = { ...base, host: vars.DB_HOST || base.host, port: Number(vars.DB_PORT) || base.port, user: vars.DB_USER || base.user,
    password: vars.DB_PASSWORD ?? base.password, database: undefined };
  if ('DB_SSL' in vars) o.ssl = /^(1|true|sim|yes)$/i.test(vars.DB_SSL) ? { rejectUnauthorized: false } : undefined;
  try { const c = await mysql.createConnection(o); await c.query('SELECT 1'); await c.end(); }
  catch (e) { throw new Error(traduzirErroDB(e)); }
}

const status = () => ({
  conectado: !!(pool || sqlite), erro: ultimoErro, modo: atual,
  banco: atual === 'local' ? 'dados deste computador' : opcoes().database, servidor: atual === 'local' ? '' : opcoes().host
});

async function q(sql, params = []) {
  if (atual === 'local') { const [r] = await exclusivo(() => executarLocal(sql, params)); return r; }
  if (!pool) throw new Error(ultimoErro || 'Sem conexão com o banco de dados.');
  const [rows] = await pool.query(sql, params);
  return rows;
}

async function tx(fn) {
  if (atual === 'local') {
    return exclusivo(async () => {
      sqlite.exec('BEGIN');
      try {
        const r = await fn({ query: async (sql, params) => executarLocal(sql, params) });
        sqlite.exec('COMMIT');
        return r;
      } catch (e) { try { sqlite.exec('ROLLBACK'); } catch (_) {} throw e; }
    });
  }
  if (!pool) throw new Error(ultimoErro || 'Sem conexão com o banco de dados.');
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const r = await fn(conn);
    await conn.commit();
    return r;
  } catch (e) { try { await conn.rollback(); } catch (_) {} throw e; }
  finally { conn.release(); }
}

// ---------------------------------------------------------------- backup
const pastaBackup = () => path.join(app.getPath('userData'), 'backup');
const SEP = '\n-- @@\n';
const stamp = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; };

async function gerarBackup() {
  const pasta = pastaBackup();
  fs.mkdirSync(pasta, { recursive: true });
  if (atual === 'local') {
    const nome = `backup_${stamp()}.db`, arquivo = path.join(pasta, nome);
    await exclusivo(async () => sqlite.exec(`VACUUM INTO '${arquivo.replace(/'/g, "''")}'`));
    return { arquivo, nome };
  }
  const partes = [`-- SIGMA-BACKUP v1\n-- gerado em ${new Date().toISOString()}`, 'SET NAMES utf8mb4;', 'SET FOREIGN_KEY_CHECKS=0;'];
  for (const t of TABELAS) {
    partes.push(`DROP TABLE IF EXISTS \`${t}\`;`);
    const [{ 'Create Table': ddl }] = await q(`SHOW CREATE TABLE \`${t}\``);
    partes.push(ddl + ';');
    const linhas = await q(`SELECT * FROM \`${t}\``);
    if (!linhas.length) continue;
    const cols = Object.keys(linhas[0]).map(c => `\`${c}\``).join(',');
    for (let i = 0; i < linhas.length; i += 200) {
      const valores = linhas.slice(i, i + 200).map(l => '(' + Object.values(l).map(v => mysqlCore.escape(v)).join(',') + ')').join(',\n');
      partes.push(`INSERT INTO \`${t}\` (${cols}) VALUES\n${valores};`);
    }
  }
  partes.push('SET FOREIGN_KEY_CHECKS=1;');
  const nome = `backup_${stamp()}.sql`, arquivo = path.join(pasta, nome);
  fs.writeFileSync(arquivo, partes.join(SEP), 'utf8');
  return { arquivo, nome };
}

function listarBackups() {
  const ext = atual === 'local' ? '.db' : '.sql';
  try {
    return fs.readdirSync(pastaBackup()).filter(f => f.toLowerCase().endsWith(ext) && f.startsWith('backup_')).map(f => {
      const arquivo = path.join(pastaBackup(), f), st = fs.statSync(arquivo);
      return { nome: f, arquivo, tamanho: st.size, data: st.mtime.toISOString() };
    }).sort((a, b) => b.data.localeCompare(a.data));
  } catch (_) { return []; }
}

async function restaurarBackup(arquivo) {
  if (atual === 'local') {
    if (!/\.db$/i.test(arquivo)) throw new Error('Neste modo, escolha um backup de arquivo (.db).');
    if (fs.readFileSync(arquivo).subarray(0, 15).toString('latin1') !== 'SQLite format 3') throw new Error('Este arquivo não é um backup do Sigma.');
    const seguranca = path.join(pastaBackup(), 'antes_da_restauracao.db');
    fs.mkdirSync(pastaBackup(), { recursive: true });
    fs.rmSync(seguranca, { force: true });
    await exclusivo(async () => sqlite.exec(`VACUUM INTO '${seguranca.replace(/'/g, "''")}'`));
    await desconectar();
    fs.copyFileSync(arquivo, arquivoLocal());
    for (const sufixo of ['-wal', '-shm']) fs.rmSync(arquivoLocal() + sufixo, { force: true });
    await conectar();
    return;
  }
  if (!/\.sql$/i.test(arquivo)) throw new Error('Neste modo, escolha um backup .sql.');
  const txt = fs.readFileSync(arquivo, 'utf8').replace(/^\uFEFF/, '');
  if (!txt.startsWith('-- SIGMA-BACKUP')) throw new Error('Este arquivo não é um backup do Sigma.');
  const conn = await pool.getConnection();
  try {
    for (const parte of txt.split(SEP)) {
      const s = parte.trim();
      if (!s || s.split('\n').every(l => !l.trim() || l.startsWith('--'))) continue;
      await conn.query(s);
    }
  } finally { try { await conn.query('SET FOREIGN_KEY_CHECKS=1'); } catch (_) {} conn.release(); }
  await conectar();
}

// Exporta cada tabela em um arquivo .DBF (dBase) dentro de uma pasta nova
async function exportarDbf(pasta) {
  const { escreverDbf } = require('./dbf');
  const dir = path.join(pasta, `sigma_dbf_${stamp()}`);
  fs.mkdirSync(dir, { recursive: true });
  const arquivos = [];
  for (const t of TABELAS) {
    const colunas = (atual === 'local' ? (await q(`PRAGMA table_info(${t})`)).map(c => c.name) : (await q(`SHOW COLUMNS FROM ${t}`)).map(c => c.Field)).filter(c => !(t === 'usuarios' && c === 'senha'));
    const linhas = await q(`SELECT * FROM ${t}`);
    const nome = `${t}.dbf`;
    escreverDbf(path.join(dir, nome), colunas, linhas);
    arquivos.push({ nome, registros: linhas.length });
  }
  return { pasta: dir, arquivos };
}

module.exports = {
  exportarDbf,
  caminhoEnv, lerEnvArquivo, salvarEnv, cfg, conectar, desconectar, testar, status, traduzirErroDB,
  q, tx, TABELAS, pastaBackup, gerarBackup, listarBackups, restaurarBackup,
  modoPreferido, definirModo, arquivoLocal, lerPref, gravarPref
};
