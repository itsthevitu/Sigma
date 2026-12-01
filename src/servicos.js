// Regras de negócio. Cada rota recebe (dados, sessao) e devolve um valor serializável.
// O processo principal chama chamar(canal, dados); permissões são verificadas aqui.
const crypto = require('crypto');
const db = require('./db');
const { q, tx } = db;

let sessao = null; // { id, usuario, nome, perfil }

// ---------------------------------------------------------------- utilitários
const r2 = n => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const r3 = n => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
const r4 = n => Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
const num = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const txt = (v, max = 250) => String(v ?? '').trim().slice(0, max);
const fmtQ = n => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const ehData = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
const exigir = (cond, msg) => { if (!cond) throw new Error(msg); };
const like = s => `%${String(s).replace(/[%_\\]/g, m => '\\' + m)}%`;

function agora() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
function hoje() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
const addDias = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const difDias = (a, b) => Math.round((new Date(b + 'T12:00:00Z') - new Date(a + 'T12:00:00Z')) / 86400000);
// guarda só textos e números simples dos campos específicos do ramo
function extrasJson(o, max = 1500) {
  if (!o || typeof o !== 'object') return null;
  const limpo = {};
  for (const [k, v] of Object.entries(o)) {
    if (!/^[\w]{1,30}$/.test(k)) continue;
    const t = String(v ?? '').trim().slice(0, 300);
    if (t) limpo[k] = t;
  }
  const j = JSON.stringify(limpo);
  return Object.keys(limpo).length && j.length <= max ? j : null;
}
function somarMeses(iso, n) {
  const [a, m, d] = iso.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

function hashSenha(senha) {
  const sal = crypto.randomBytes(16).toString('hex');
  return `${sal}:${crypto.scryptSync(senha, sal, 64).toString('hex')}`;
}
function conferirSenha(senha, guardado) {
  const [sal, h] = String(guardado || '').split(':');
  if (!sal || !h) return false;
  const calc = crypto.scryptSync(senha, sal, 64);
  const orig = Buffer.from(h, 'hex');
  return orig.length === calc.length && crypto.timingSafeEqual(orig, calc);
}

// ---------------------------------------------------------------- estoque (núcleo)
// Toda alteração de saldo passa por aqui: trava a linha, valida saldo, recalcula custo médio e grava o histórico.
async function movimentar(conn, m) {
  const [rows] = await conn.query('SELECT id, nome, unidade, estoque, custo_medio FROM produtos WHERE id = ? FOR UPDATE', [m.produto_id]);
  const p = rows[0];
  exigir(p, 'Produto não encontrado.');
  const qtd = r3(m.quantidade);
  exigir(qtd > 0, `Quantidade inválida para "${p.nome}".`);
  const antes = Number(p.estoque), cm = Number(p.custo_medio);
  const saldo = r3(m.tipo === 'entrada' ? antes + qtd : antes - qtd);
  exigir(saldo >= 0 || m.permitirNegativo, `Estoque insuficiente de "${p.nome}": disponível ${fmtQ(antes)} ${p.unidade}, necessário ${fmtQ(qtd)} ${p.unidade}.`);

  const cu = m.custo_unit == null ? cm : Number(m.custo_unit);
  let novoCusto = cm;
  if (m.tipo === 'entrada' && m.custo_unit != null && m.recalcular !== false) {
    novoCusto = saldo > 0 ? ((antes * cm) + (qtd * cu)) / saldo : cu; // custo médio ponderado
  }
  await conn.query('UPDATE produtos SET estoque = ?, custo_medio = ? WHERE id = ?', [saldo, r4(novoCusto), p.id]);
  await conn.query(
    `INSERT INTO movimentacoes (produto_id, tipo, origem, quantidade, custo_unit, saldo_apos, doc_tipo, doc_id, usuario_id, obs, criado_em)
     VALUES (?,?,?,?,?,?,?,?,?,?, ?)`,
    [p.id, m.tipo, m.origem, qtd, r4(cu), saldo, m.doc_tipo || null, m.doc_id || null, sessao?.id || null, m.obs ? txt(m.obs) : null, m.data || agora()]
  );
  return { custoAntes: cm, saldo, nome: p.nome };
}

async function criarLancamentos(conn, { tipo, descricao, valor, forma, vencimento, parcelas, parceiro_id, doc_tipo, doc_id, categoria, data, entrada, forma_entrada, forma_futura }) {
  const pagoEm = ehData(data) ? data : hoje();
  const cat = categoria || null;
  const pago = (desc, v, f) => conn.query(
    `INSERT INTO lancamentos (tipo, descricao, categoria, valor, vencimento, pago_em, forma, status, parceiro_id, doc_tipo, doc_id, usuario_id)
     VALUES (?,?,?,?,?,?,?, 'pago', ?,?,?,?)`,
    [tipo, desc, cat, v, pagoEm, pagoEm, f, parceiro_id || null, doc_tipo, doc_id, sessao?.id || null]);
  if (forma !== 'prazo') { await pago(descricao, valor, forma); return; }
  exigir(ehData(vencimento), 'Informe o vencimento da primeira parcela.');
  let restante = valor;
  const ent = r2(num(entrada));
  if (ent > 0) {
    exigir(ent < valor, 'A entrada precisa ser menor que o total. Para pagar tudo agora, escolha outra forma de pagamento.');
    await pago(`${descricao} (entrada)`, ent, ['dinheiro', 'pix', 'cartao', 'boleto'].includes(forma_entrada) ? forma_entrada : 'pix');
    restante = r2(valor - ent);
  }
  const n = Math.min(Math.max(parseInt(parcelas, 10) || 1, 1), 24);
  const base = r2(restante / n);
  for (let i = 0; i < n; i++) {
    const v = i === n - 1 ? r2(restante - base * (n - 1)) : base;
    await conn.query(
      `INSERT INTO lancamentos (tipo, descricao, categoria, valor, vencimento, forma, status, parceiro_id, doc_tipo, doc_id, usuario_id)
       VALUES (?,?,?,?,?,?, 'aberto', ?,?,?,?)`,
      [tipo, n > 1 ? `${descricao} (${i + 1}/${n})` : descricao, cat, v, somarMeses(vencimento, i), ['dinheiro', 'pix', 'cartao', 'boleto'].includes(forma_futura) ? forma_futura : 'prazo', parceiro_id || null, doc_tipo, doc_id, sessao?.id || null]);
  }
}

// Cancela um documento: devolve cada movimentação ao estoque e cancela os lançamentos financeiros.
async function cancelarDocumento(conn, tipo, tabela, id) {
  const [docs] = await conn.query(`SELECT id, status FROM ${tabela} WHERE id = ? FOR UPDATE`, [id]);
  exigir(docs[0], 'Documento não encontrado.');
  exigir(docs[0].status === 'ativa' || docs[0].status === 'concluida', 'Este documento já foi cancelado.');
  const [movs] = await conn.query('SELECT * FROM movimentacoes WHERE doc_tipo = ? AND doc_id = ? AND estornada = 0 ORDER BY id DESC', [tipo, id]);
  for (const mv of movs) {
    await movimentar(conn, {
      produto_id: mv.produto_id, tipo: mv.tipo === 'entrada' ? 'saida' : 'entrada', origem: 'estorno',
      quantidade: mv.quantidade, custo_unit: mv.custo_unit, recalcular: false,
      doc_tipo: tipo, doc_id: id, obs: `Estorno do documento #${id}`
    });
    await conn.query('UPDATE movimentacoes SET estornada = 1 WHERE id = ?', [mv.id]);
  }
  await conn.query("UPDATE lancamentos SET status = 'cancelado' WHERE doc_tipo = ? AND doc_id = ? AND status <> 'cancelado'", [tipo, id]);
  await conn.query(`UPDATE ${tabela} SET status = 'cancelada' WHERE id = ?`, [id]);
}

// ---------------------------------------------------------------- rotas
const rotas = {};
const PUBLICAS = new Set(['config:publica', 'armazenamento:estado', 'armazenamento:definir', 'db:status', 'db:config-ler', 'db:config-salvar', 'db:testar', 'auth:situacao', 'auth:login', 'auth:primeiro-acesso']);
const ADMIN = new Set(['config:salvar', 'usuarios:listar', 'usuarios:salvar', 'backup:gerar', 'backup:listar', 'backup:restaurar', 'backup:dbf',
  'compras:cancelar', 'vendas:cancelar', 'producao:cancelar', 'fin:reabrir', 'produtos:excluir', 'parceiros:excluir']);

// ---- conexão com o banco
rotas['db:status'] = async () => db.status();
rotas['db:config-ler'] = async () => {
  if (db.status().conectado) exigir(sessao?.perfil === 'admin', 'Apenas administradores podem ver a conexão.');
  const c = db.cfg();
  return { DB_HOST: c.DB_HOST || 'localhost', DB_PORT: c.DB_PORT || '3306', DB_USER: c.DB_USER || 'root', DB_NAME: c.DB_NAME || 'sigma',
    DB_SSL: /^(1|true|sim|yes)$/i.test(c.DB_SSL || '') ? 'true' : 'false', senhaDefinida: !!c.DB_PASSWORD, arquivo: db.caminhoEnv() };
};
rotas['db:testar'] = async (d) => {
  if (db.status().conectado) exigir(sessao?.perfil === 'admin', 'Apenas administradores.');
  await db.testar(montarVars(d)); return true;
};
rotas['db:config-salvar'] = async (d) => {
  if (db.status().conectado) exigir(sessao?.perfil === 'admin', 'Apenas administradores.');
  db.salvarEnv(montarVars(d));
  db.definirModo('mysql');
  sessao = null;
  await db.conectar();
  return db.status();
};
function montarVars(d) {
  const v = { DB_HOST: txt(d.DB_HOST, 200) || 'localhost', DB_PORT: txt(d.DB_PORT, 6) || '3306', DB_USER: txt(d.DB_USER, 80) || 'root',
    DB_NAME: txt(d.DB_NAME, 64) || 'sigma', DB_SSL: d.DB_SSL === 'true' || d.DB_SSL === true ? 'true' : 'false' };
  if (d.DB_PASSWORD) v.DB_PASSWORD = String(d.DB_PASSWORD);
  return v;
}

// ---- onde os dados ficam guardados (neste computador ou MySQL)
rotas['armazenamento:estado'] = async () => ({ ...db.status(), preferido: db.modoPreferido(), arquivo: db.modoPreferido() === 'local' ? db.arquivoLocal() : null });
rotas['armazenamento:definir'] = async (d) => {
  db.definirModo(d.modo === 'mysql' ? 'mysql' : 'local');
  sessao = null;
  try { await db.conectar(); } catch (_) { /* o estado devolvido traz o erro */ }
  return db.status();
};

// ---- configurações do negócio (ramo etc.)
const RAMOS_VALIDOS = ['personalizados', 'roupas', 'perfumaria', 'mercado', 'outro'];
const PADRAO_CONFIG = { ramo: 'personalizados', usa_producao: '1', empresa: '', empresa_doc: '', empresa_tel: '', empresa_end: '', empresa_msg: 'Obrigado pela preferência!', modelo_impressao: 'a4', empresa_logo: '', logo_locais: 'login,menu,inicio,comprovante' };
async function lerConfig() {
  const c = { ...PADRAO_CONFIG };
  (await q('SELECT chave, valor FROM configuracoes')).forEach(r => { c[r.chave] = r.valor; });
  return c;
}
async function gravarConfig(chave, valor) {
  const [ex] = await q('SELECT chave FROM configuracoes WHERE chave = ?', [chave]);
  if (ex) await q('UPDATE configuracoes SET valor = ? WHERE chave = ?', [String(valor), chave]);
  else await q('INSERT INTO configuracoes (chave, valor) VALUES (?,?)', [chave, String(valor)]);
}
// grava só as chaves que vierem em d
async function salvarConfigObj(d) {
  if ('ramo' in d) await gravarConfig('ramo', RAMOS_VALIDOS.includes(d.ramo) ? d.ramo : 'personalizados');
  if ('usa_producao' in d) await gravarConfig('usa_producao', d.usa_producao === false || d.usa_producao === '0' || d.usa_producao === 0 ? '0' : '1');
  for (const k of ['empresa', 'empresa_doc', 'empresa_tel', 'empresa_end', 'empresa_msg']) if (k in d) await gravarConfig(k, txt(d[k], k === 'empresa_msg' ? 200 : 150));
  if ('empresa_logo' in d) {
    const logo = String(d.empresa_logo || '');
    exigir(logo === '' || (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(logo) && logo.length <= 600000), 'Imagem da logo inválida ou muito grande. Use PNG ou JPG de até 400 KB.');
    await gravarConfig('empresa_logo', logo);
  }
  if ('logo_locais' in d) await gravarConfig('logo_locais', String(d.logo_locais || '').split(',').filter(x => ['login', 'menu', 'inicio', 'comprovante'].includes(x)).join(','));
  if ('modelo_impressao' in d) await gravarConfig('modelo_impressao', ['a4', 'cupom80', 'cupom58'].includes(d.modelo_impressao) ? d.modelo_impressao : 'a4');
}
rotas['config:ler'] = async () => lerConfig();
// aparece antes do login: só nome e logo da empresa
rotas['config:publica'] = async () => { const c = await lerConfig(); return { empresa: c.empresa, empresa_logo: c.empresa_logo, logo_locais: c.logo_locais }; };
rotas['config:salvar'] = async (d) => { await salvarConfigObj(d); return lerConfig(); };

// ---- autenticação
rotas['auth:situacao'] = async () => {
  const [{ n }] = await q('SELECT COUNT(*) AS n FROM usuarios');
  return { semUsuarios: Number(n) === 0, usuario: sessao };
};
rotas['auth:primeiro-acesso'] = async (d) => {
  const [{ n }] = await q('SELECT COUNT(*) AS n FROM usuarios');
  exigir(Number(n) === 0, 'O primeiro acesso já foi realizado.');
  const usuario = txt(d.usuario, 60).toLowerCase(), nome = txt(d.nome, 120), senha = String(d.senha || '');
  exigir(usuario && nome, 'Informe usuário e nome.');
  exigir(senha.length >= 6, 'A senha precisa ter pelo menos 6 caracteres.');
  const r = await q("INSERT INTO usuarios (usuario, nome, senha, perfil) VALUES (?,?,?, 'admin')", [usuario, nome, hashSenha(senha)]);
  await salvarConfigObj(d);
  sessao = { id: r.insertId, usuario, nome, perfil: 'admin' };
  return sessao;
};
rotas['auth:login'] = async (d) => {
  const usuario = txt(d.usuario, 60).toLowerCase();
  const rows = await q('SELECT * FROM usuarios WHERE usuario = ? LIMIT 1', [usuario]);
  const u = rows[0];
  if (!u || !u.ativo || !conferirSenha(String(d.senha || ''), u.senha)) throw new Error('Usuário ou senha incorretos.');
  sessao = { id: u.id, usuario: u.usuario, nome: u.nome, perfil: u.perfil };
  return sessao;
};
rotas['auth:sair'] = async () => { sessao = null; return true; };
rotas['auth:trocar-senha'] = async (d) => {
  const [u] = await q('SELECT senha FROM usuarios WHERE id = ?', [sessao.id]);
  exigir(conferirSenha(String(d.atual || ''), u.senha), 'A senha atual está incorreta.');
  exigir(String(d.nova || '').length >= 6, 'A nova senha precisa ter pelo menos 6 caracteres.');
  await q('UPDATE usuarios SET senha = ? WHERE id = ?', [hashSenha(String(d.nova)), sessao.id]);
  return true;
};

// ---- usuários (admin)
rotas['usuarios:listar'] = async () => q('SELECT id, usuario, nome, perfil, ativo, criado_em FROM usuarios ORDER BY usuario');
rotas['usuarios:salvar'] = async (d) => {
  const usuario = txt(d.usuario, 60).toLowerCase(), nome = txt(d.nome, 120);
  const perfil = d.perfil === 'admin' ? 'admin' : 'operador', ativo = d.ativo === false || d.ativo === 0 ? 0 : 1;
  exigir(usuario && nome, 'Informe usuário e nome.');
  if (d.id) {
    if (Number(d.id) === sessao.id) exigir(perfil === 'admin' && ativo, 'Você não pode remover seu próprio acesso de administrador.');
    await q('UPDATE usuarios SET usuario=?, nome=?, perfil=?, ativo=? WHERE id=?', [usuario, nome, perfil, ativo, d.id]);
    if (d.senha) {
      exigir(String(d.senha).length >= 6, 'A senha precisa ter pelo menos 6 caracteres.');
      await q('UPDATE usuarios SET senha=? WHERE id=?', [hashSenha(String(d.senha)), d.id]);
    }
  } else {
    exigir(String(d.senha || '').length >= 6, 'A senha precisa ter pelo menos 6 caracteres.');
    await q('INSERT INTO usuarios (usuario, nome, senha, perfil, ativo) VALUES (?,?,?,?,?)', [usuario, nome, hashSenha(String(d.senha)), perfil, ativo]);
  }
  return true;
};

// ---- produtos
rotas['produtos:listar'] = async (d = {}) => {
  const w = [], p = [];
  if (d.tipo) { w.push('tipo = ?'); p.push(d.tipo); }
  if (d.apenasAtivos) w.push('ativo = 1');
  if (d.busca) { w.push('(nome LIKE ? OR codigo LIKE ? OR extras LIKE ?)'); p.push(like(d.busca), like(d.busca), like(d.busca)); }
  if (d.baixo) w.push('estoque_minimo > 0 AND estoque <= estoque_minimo');
  return q(`SELECT *, (estoque_minimo > 0 AND estoque <= estoque_minimo) AS baixo FROM produtos
            ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY nome LIMIT 2000`, p);
};
rotas['produtos:salvar'] = async (d) => {
  const nome = txt(d.nome, 150), tipo = d.tipo === 'materia_prima' ? 'materia_prima' : 'produto_acabado', extras = extrasJson(d.extras);
  const unidade = txt(d.unidade, 8) || 'un';
  const preco = r2(num(d.preco_venda)), minimo = r3(num(d.estoque_minimo)), ativo = d.ativo === false || d.ativo === 0 ? 0 : 1;
  exigir(nome, 'Informe o nome do produto.');
  exigir(preco >= 0 && minimo >= 0, 'Valores não podem ser negativos.');
  return tx(async conn => {
    if (d.id) {
      let codigo = txt(d.codigo, 40);
      exigir(codigo, 'Informe o código.');
      await conn.query('UPDATE produtos SET codigo=?, nome=?, tipo=?, unidade=?, custo_medio=?, preco_venda=?, estoque_minimo=?, extras=?, ativo=? WHERE id=?',
        [codigo, nome, tipo, unidade, r4(num(d.custo_medio)), preco, minimo, extras, ativo, d.id]);
      return { id: d.id, codigo };
    }
    const custo = r4(num(d.custo_medio)), inicial = r3(num(d.estoque_inicial));
    exigir(custo >= 0 && inicial >= 0, 'Valores não podem ser negativos.');
    const [r] = await conn.query('INSERT INTO produtos (codigo, nome, tipo, unidade, custo_medio, preco_venda, estoque_minimo, extras, ativo) VALUES (?,?,?,?,?,?,?,?,?)',
      [txt(d.codigo, 40) || `tmp-${Date.now()}`, nome, tipo, unidade, custo, preco, minimo, extras, ativo]);
    let codigoFinal = txt(d.codigo, 40);
    if (!codigoFinal) { // código automático: só números (01, 02…)
      let n = r.insertId;
      for (;;) {
        codigoFinal = String(n).padStart(2, '0');
        const [ex] = await conn.query('SELECT id FROM produtos WHERE codigo = ? AND id <> ?', [codigoFinal, r.insertId]);
        if (!ex.length) break;
        n++;
      }
      await conn.query('UPDATE produtos SET codigo = ? WHERE id = ?', [codigoFinal, r.insertId]);
    }
    if (inicial > 0) await movimentar(conn, { produto_id: r.insertId, tipo: 'entrada', origem: 'ajuste', quantidade: inicial, custo_unit: custo, obs: 'Estoque inicial' });
    return { id: r.insertId, codigo: codigoFinal };
  });
};
// Balanço: define a quantidade em estoque e o custo de vários produtos de uma vez
rotas['produtos:balanco'] = async (d) => tx(async conn => {
  let alterados = 0;
  for (const it of d.itens || []) {
    const [rows] = await conn.query('SELECT id, estoque, custo_medio FROM produtos WHERE id = ? FOR UPDATE', [it.produto_id]);
    const p = rows[0];
    if (!p) continue;
    const contado = r3(num(it.quantidade));
    const custo = it.custo == null || it.custo === '' ? null : r4(num(it.custo));
    exigir(contado >= 0 && (custo == null || custo >= 0), 'Quantidade e custo não podem ser negativos.');
    if (custo != null && custo !== r4(p.custo_medio)) { await conn.query('UPDATE produtos SET custo_medio = ? WHERE id = ?', [custo, p.id]); alterados++; }
    const diff = r3(contado - Number(p.estoque));
    if (diff !== 0) {
      await movimentar(conn, { produto_id: p.id, tipo: diff > 0 ? 'entrada' : 'saida', origem: 'inventario', quantidade: Math.abs(diff),
        custo_unit: custo ?? Number(p.custo_medio), recalcular: false, permitirNegativo: true, obs: 'Balanço de estoque' });
      alterados++;
    }
  }
  return { alterados };
});
rotas['produtos:excluir'] = async (d) => {
  const [a] = await q('SELECT COUNT(*) AS n FROM movimentacoes WHERE produto_id = ?', [d.id]);
  const [b] = await q('SELECT COUNT(*) AS n FROM receitas WHERE insumo_id = ?', [d.id]);
  exigir(Number(a.n) === 0 && Number(b.n) === 0, 'Este produto tem histórico ou é usado em fichas técnicas. Desative-o em vez de excluir.');
  await q('DELETE FROM receitas WHERE produto_id = ?', [d.id]);
  await q('DELETE FROM produtos WHERE id = ?', [d.id]);
  return true;
};
rotas['produtos:receita-ler'] = async (d) => q(
  `SELECT r.insumo_id, r.quantidade, p.nome, p.codigo, p.unidade, p.custo_medio, p.estoque
   FROM receitas r JOIN produtos p ON p.id = r.insumo_id WHERE r.produto_id = ? ORDER BY p.nome`, [d.produto_id]);
rotas['produtos:receita-salvar'] = async (d) => tx(async conn => {
  const [pr] = await conn.query('SELECT tipo FROM produtos WHERE id = ?', [d.produto_id]);
  exigir(pr[0] && pr[0].tipo === 'produto_acabado', 'Só produtos (e não matérias-primas) têm receita.');
  const vistos = new Set();
  await conn.query('DELETE FROM receitas WHERE produto_id = ?', [d.produto_id]);
  for (const it of d.itens || []) {
    const qtd = r3(num(it.quantidade)); // quantidade de insumo para 1 unidade do produto
    exigir(it.insumo_id && qtd > 0, 'Cada material precisa de uma quantidade maior que zero.');
    exigir(Number(it.insumo_id) !== Number(d.produto_id), 'Um produto não pode ser material dele mesmo.');
    exigir(!vistos.has(it.insumo_id), 'Há materiais repetidos na receita.');
    vistos.add(it.insumo_id);
    await conn.query('INSERT INTO receitas (produto_id, insumo_id, quantidade) VALUES (?,?,?)', [d.produto_id, it.insumo_id, qtd]);
  }
  return true;
});

// ---- clientes e fornecedores
rotas['parceiros:listar'] = async (d = {}) => {
  const tipo = d.tipo === 'fornecedor' ? 'fornecedor' : 'cliente';
  const w = ['p.tipo = ?'], p = [tipo];
  if (d.apenasAtivos) w.push('p.ativo = 1');
  if (d.busca) { w.push('(p.nome LIKE ? OR p.documento LIKE ? OR p.telefone LIKE ?)'); p.push(like(d.busca), like(d.busca), like(d.busca)); }
  const tabela = tipo === 'cliente' ? 'vendas' : 'compras', col = tipo === 'cliente' ? 'cliente_id' : 'fornecedor_id';
  const lanc = tipo === 'cliente' ? 'receber' : 'pagar';
  return q(`SELECT p.*,
      (SELECT COALESCE(SUM(t.total),0) FROM ${tabela} t WHERE t.${col} = p.id AND t.status = 'ativa') AS total_movimentado,
      (SELECT COALESCE(SUM(l.valor),0) FROM lancamentos l WHERE l.parceiro_id = p.id AND l.tipo = '${lanc}' AND l.status = 'aberto') AS em_aberto
    FROM parceiros p WHERE ${w.join(' AND ')} ORDER BY p.nome LIMIT 2000`, p);
};
rotas['parceiros:salvar'] = async (d) => {
  const tipo = d.tipo === 'fornecedor' ? 'fornecedor' : 'cliente', nome = txt(d.nome, 150);
  exigir(nome, 'Informe o nome.');
  const v = [tipo, nome, txt(d.documento, 20), txt(d.telefone, 30), txt(d.email, 120), txt(d.endereco, 200), txt(d.cidade, 80),
    txt(d.uf, 2).toUpperCase(), txt(d.obs, 500), d.ativo === false || d.ativo === 0 ? 0 : 1].map(x => x === '' ? null : x);
  if (d.id) {
    await q('UPDATE parceiros SET tipo=?, nome=?, documento=?, telefone=?, email=?, endereco=?, cidade=?, uf=?, obs=?, ativo=? WHERE id=?', [...v, d.id]);
    return { id: d.id };
  }
  const r = await q('INSERT INTO parceiros (tipo, nome, documento, telefone, email, endereco, cidade, uf, obs, ativo) VALUES (?,?,?,?,?,?,?,?,?,?)', v);
  return { id: r.insertId };
};
rotas['parceiros:excluir'] = async (d) => {
  const [a] = await q('SELECT (SELECT COUNT(*) FROM vendas WHERE cliente_id = ?) + (SELECT COUNT(*) FROM compras WHERE fornecedor_id = ?) + (SELECT COUNT(*) FROM lancamentos WHERE parceiro_id = ?) AS n', [d.id, d.id, d.id]);
  exigir(Number(a.n) === 0, 'Este cadastro tem movimentações. Desative-o em vez de excluir.');
  await q('DELETE FROM parceiros WHERE id = ?', [d.id]);
  return true;
};
rotas['parceiros:historico'] = async (d) => {
  const [p] = await q('SELECT tipo FROM parceiros WHERE id = ?', [d.id]);
  exigir(p, 'Cadastro não encontrado.');
  const docs = p.tipo === 'cliente'
    ? await q("SELECT id, criado_em, total, forma, status FROM vendas WHERE cliente_id = ? ORDER BY id DESC LIMIT 30", [d.id])
    : await q("SELECT id, criado_em, total, forma, status FROM compras WHERE fornecedor_id = ? ORDER BY id DESC LIMIT 30", [d.id]);
  const abertos = await q("SELECT id, descricao, valor, vencimento FROM lancamentos WHERE parceiro_id = ? AND status = 'aberto' ORDER BY vencimento LIMIT 30", [d.id]);
  return { tipo: p.tipo, docs, abertos };
};

// ---- movimentações de estoque
rotas['movs:listar'] = async (d = {}) => {
  const w = [], p = [];
  if (ehData(d.de)) { w.push('m.criado_em >= ?'); p.push(d.de + ' 00:00:00'); }
  if (ehData(d.ate)) { w.push('m.criado_em <= ?'); p.push(d.ate + ' 23:59:59'); }
  if (d.produto_id) { w.push('m.produto_id = ?'); p.push(d.produto_id); }
  if (d.tipo) { w.push('m.tipo = ?'); p.push(d.tipo); }
  if (d.origem) { w.push('m.origem = ?'); p.push(d.origem); }
  if (d.busca) { w.push('(pr.nome LIKE ? OR pr.codigo LIKE ?)'); p.push(like(d.busca), like(d.busca)); }
  return q(`SELECT m.*, pr.nome AS produto, pr.codigo, pr.unidade, u.nome AS usuario
            FROM movimentacoes m JOIN produtos pr ON pr.id = m.produto_id LEFT JOIN usuarios u ON u.id = m.usuario_id
            ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY m.id DESC LIMIT 1000`, p);
};
// Lançamento manual: entrada/saída avulsa, perda, uso interno ou contagem de inventário
rotas['movs:ajuste'] = async (d) => tx(async conn => {
  const origens = ['ajuste', 'perda', 'uso_interno', 'inventario'];
  const origem = origens.includes(d.origem) ? d.origem : 'ajuste';
  const obs = txt(d.obs, 250);
  exigir(d.produto_id, 'Escolha o produto.');
  if (origem === 'inventario') {
    const [r] = await conn.query('SELECT estoque FROM produtos WHERE id = ? FOR UPDATE', [d.produto_id]);
    exigir(r[0], 'Produto não encontrado.');
    const contado = r3(num(d.quantidade)), atual = Number(r[0].estoque);
    exigir(contado >= 0, 'A contagem não pode ser negativa.');
    const diff = r3(contado - atual);
    if (diff === 0) return { alterou: false };
    await movimentar(conn, { produto_id: d.produto_id, tipo: diff > 0 ? 'entrada' : 'saida', origem, quantidade: Math.abs(diff), obs: obs || `Contagem: ${fmtQ(contado)}` });
    return { alterou: true };
  }
  const tipo = origem === 'ajuste' ? (d.tipo === 'saida' ? 'saida' : 'entrada') : 'saida';
  const custo = tipo === 'entrada' && d.custo_unit !== '' && d.custo_unit != null ? r4(num(d.custo_unit)) : null;
  await movimentar(conn, { produto_id: d.produto_id, tipo, origem, quantidade: num(d.quantidade), custo_unit: custo, obs });
  return { alterou: true };
});

// ---- itens de documento (compra e venda)
function validarItens(itens, campoValor) {
  exigir(Array.isArray(itens) && itens.length, 'Adicione pelo menos um item.');
  return itens.map(i => {
    const qtd = r3(num(i.quantidade)), valor = campoValor === 'preco_unit' ? r2(num(i.preco_unit)) : r4(num(i.custo_unit));
    exigir(i.produto_id && qtd > 0, 'Todos os itens precisam de produto e quantidade maior que zero.');
    exigir(valor >= 0, 'Valores não podem ser negativos.');
    return { produto_id: i.produto_id, quantidade: qtd, valor };
  });
}
async function exigirProdutosAtivos(conn, itens) {
  const ids = [...new Set(itens.map(i => i.produto_id))];
  const [rows] = await conn.query('SELECT id, nome, ativo FROM produtos WHERE id IN (?)', [ids]);
  exigir(rows.length === ids.length, 'Há produtos inexistentes na lista.');
  const inativo = rows.find(r => !r.ativo);
  exigir(!inativo, `O produto "${inativo && inativo.nome}" está inativo.`);
}
const FORMAS = ['dinheiro', 'pix', 'cartao', 'boleto', 'prazo'];

// ---- compras (entrada de matéria-prima e produtos)
rotas['compras:listar'] = async (d = {}) => {
  const w = [], p = [];
  if (ehData(d.de)) { w.push('c.criado_em >= ?'); p.push(d.de + ' 00:00:00'); }
  if (ehData(d.ate)) { w.push('c.criado_em <= ?'); p.push(d.ate + ' 23:59:59'); }
  if (d.status) { w.push('c.status = ?'); p.push(d.status); }
  if (d.busca) { w.push('(f.nome LIKE ? OR c.id = ?)'); p.push(like(d.busca), num(d.busca)); }
  return q(`SELECT c.*, f.nome AS fornecedor, u.nome AS usuario_nome FROM compras c
            LEFT JOIN parceiros f ON f.id = c.fornecedor_id LEFT JOIN usuarios u ON u.id = c.usuario_id
            ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY c.id DESC LIMIT 500`, p);
};
rotas['compras:obter'] = async (d) => {
  const [c] = await q('SELECT c.*, f.nome AS fornecedor FROM compras c LEFT JOIN parceiros f ON f.id = c.fornecedor_id WHERE c.id = ?', [d.id]);
  exigir(c, 'Compra não encontrada.');
  const itens = await q('SELECT i.*, p.nome, p.codigo, p.unidade FROM compra_itens i JOIN produtos p ON p.id = i.produto_id WHERE i.compra_id = ?', [d.id]);
  return { ...c, itens };
};
rotas['compras:salvar'] = async (d) => {
  const itens = validarItens(d.itens, 'custo_unit');
  const forma = FORMAS.includes(d.forma) ? d.forma : 'dinheiro';
  return tx(async conn => {
    await exigirProdutosAtivos(conn, itens);
    const total = r2(itens.reduce((s, i) => s + i.quantidade * i.valor, 0));
    exigir(total > 0, 'O total da compra precisa ser maior que zero.');
    const [r] = await conn.query('INSERT INTO compras (fornecedor_id, total, forma, obs, usuario_id) VALUES (?,?,?,?,?)',
      [d.fornecedor_id || null, total, forma, txt(d.obs) || null, sessao.id]);
    for (const i of itens) {
      await conn.query('INSERT INTO compra_itens (compra_id, produto_id, quantidade, custo_unit) VALUES (?,?,?,?)', [r.insertId, i.produto_id, i.quantidade, i.valor]);
      await movimentar(conn, { produto_id: i.produto_id, tipo: 'entrada', origem: 'compra', quantidade: i.quantidade, custo_unit: i.valor, doc_tipo: 'compra', doc_id: r.insertId });
    }
    await criarLancamentos(conn, { tipo: 'pagar', descricao: `Compra #${r.insertId}`, valor: total, forma, vencimento: d.vencimento, parcelas: d.parcelas,
      parceiro_id: d.fornecedor_id, doc_tipo: 'compra', doc_id: r.insertId, categoria: 'Compras (estoque)', forma_futura: d.forma_futura });
    return { id: r.insertId, total };
  });
};
rotas['compras:cancelar'] = async (d) => tx(async conn => { await cancelarDocumento(conn, 'compra', 'compras', d.id); return true; });

// ---- vendas
rotas['vendas:listar'] = async (d = {}) => {
  const w = [], p = [];
  if (ehData(d.de)) { w.push('v.criado_em >= ?'); p.push(d.de + ' 00:00:00'); }
  if (ehData(d.ate)) { w.push('v.criado_em <= ?'); p.push(d.ate + ' 23:59:59'); }
  if (d.status) { w.push('v.status = ?'); p.push(d.status); }
  if (d.busca) { w.push('(c.nome LIKE ? OR v.id = ?)'); p.push(like(d.busca), num(d.busca)); }
  return q(`SELECT v.*, c.nome AS cliente, u.nome AS usuario_nome,
              (SELECT COALESCE(SUM(i.quantidade * (i.preco_unit - i.custo_unit)),0) FROM venda_itens i WHERE i.venda_id = v.id) - v.desconto + v.acrescimo AS lucro
            FROM vendas v LEFT JOIN parceiros c ON c.id = v.cliente_id LEFT JOIN usuarios u ON u.id = v.usuario_id
            ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY v.id DESC LIMIT 500`, p);
};
rotas['vendas:obter'] = async (d) => {
  const [v] = await q('SELECT v.*, c.nome AS cliente FROM vendas v LEFT JOIN parceiros c ON c.id = v.cliente_id WHERE v.id = ?', [d.id]);
  exigir(v, 'Venda não encontrada.');
  const itens = await q('SELECT i.*, p.nome, p.codigo, p.unidade FROM venda_itens i JOIN produtos p ON p.id = i.produto_id WHERE i.venda_id = ?', [d.id]);
  const pagamentos = await q('SELECT forma, valor, detalhe FROM venda_pagamentos WHERE venda_id = ? ORDER BY id', [d.id]);
  return { ...v, itens, pagamentos };
};
const brl = n => Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
rotas['vendas:salvar'] = async (d) => {
  const itens = validarItens(d.itens, 'preco_unit');
  const data = ehData(d.data) ? d.data : hoje();
  exigir(data <= hoje(), 'A data da venda não pode ser no futuro.');
  const entrega = ehData(d.entrega) ? d.entrega : null;
  // uma ou várias formas de pagamento
  let pags = Array.isArray(d.pagamentos) && d.pagamentos.length ? d.pagamentos
    : [{ forma: d.forma, valor: null, parcelas: d.parcelas, vencimento: d.vencimento, entrada: d.entrada, forma_entrada: d.forma_entrada, forma_futura: d.forma_futura }];
  pags = pags.map(p => ({ ...p, forma: FORMAS.includes(p.forma) ? p.forma : 'dinheiro', valor: p.valor == null || p.valor === '' ? null : r2(num(p.valor)) }));
  return tx(async conn => {
    await exigirProdutosAtivos(conn, itens);
    const subtotal = r2(itens.reduce((s, i) => s + i.quantidade * i.valor, 0));
    const desconto = r2(num(d.desconto)), acrescimo = r2(num(d.acrescimo));
    exigir(desconto >= 0 && acrescimo >= 0, 'Desconto e acréscimo não podem ser negativos.');
    exigir(desconto <= subtotal, 'O desconto não pode ser maior que o subtotal.');
    const total = r2(subtotal - desconto + acrescimo);
    exigir(total > 0, 'O total da venda precisa ser maior que zero.');
    if (pags.length === 1 && pags[0].valor == null) pags[0].valor = total;
    exigir(pags.every(p => p.valor > 0), 'Informe o valor de cada forma de pagamento.');
    const soma = r2(pags.reduce((s, p) => s + p.valor, 0));
    exigir(Math.abs(soma - total) < 0.005, `A soma das formas de pagamento (${brl(soma)}) precisa ser igual ao total da venda (${brl(total)}).`);
    exigir(!pags.some(p => p.forma === 'prazo') || d.cliente_id, 'Venda a prazo exige um cliente.');
    const naoPago = d.pago === false && !!entrega; // entrega marcada e ainda não paga: vai para contas a receber
    exigir(!naoPago || d.cliente_id, 'Venda ainda não paga precisa de um cliente. Escolha ou cadastre um cliente.');
    const formaVenda = pags.length > 1 ? 'misto' : pags[0].forma;
    const colunas = ['cliente_id', 'subtotal', 'desconto', 'acrescimo', 'total', 'forma', 'obs', 'extras', 'entrega', 'usuario_id'];
    const valores = [d.cliente_id || null, subtotal, desconto, acrescimo, total, formaVenda, txt(d.obs) || null, extrasJson(d.extras || {}), entrega, sessao.id];
    if (data !== hoje()) { colunas.push('criado_em'); valores.push(`${data} 12:00:00`); }
    const [r] = await conn.query(`INSERT INTO vendas (${colunas.join(', ')}) VALUES (${colunas.map(() => '?').join(',')})`, valores);
    const negativos = [];
    for (const i of itens) {
      const m = await movimentar(conn, { produto_id: i.produto_id, tipo: 'saida', origem: 'venda', quantidade: i.quantidade, doc_tipo: 'venda', doc_id: r.insertId, permitirNegativo: true,
        ...(data !== hoje() ? { data: `${data} 12:00:00` } : {}) });
      if (m.saldo < 0) negativos.push({ nome: m.nome, saldo: m.saldo });
      await conn.query('INSERT INTO venda_itens (venda_id, produto_id, quantidade, preco_unit, custo_unit) VALUES (?,?,?,?,?)',
        [r.insertId, i.produto_id, i.quantidade, i.valor, r4(m.custoAntes)]);
    }
    for (const p of pags) {
      let detalhe = null;
      const aReceber = naoPago && p.forma !== 'prazo';
      if (aReceber) detalhe = 'a receber (ainda não pago)';
      if (p.forma === 'prazo') {
        const n = Math.max(1, parseInt(p.parcelas, 10) || 1);
        detalhe = `${num(p.entrada) > 0 ? `entrada ${brl(num(p.entrada))}; ` : ''}${n}x${['dinheiro', 'pix', 'cartao', 'boleto'].includes(p.forma_futura) ? `; depois em ${p.forma_futura}` : ''}`;
      }
      await conn.query('INSERT INTO venda_pagamentos (venda_id, forma, valor, detalhe) VALUES (?,?,?,?)', [r.insertId, p.forma, p.valor, detalhe]);
      await criarLancamentos(conn, { tipo: 'receber', descricao: pags.length > 1 ? `Venda #${r.insertId} (${p.forma})` : `Venda #${r.insertId}`, valor: p.valor,
        forma: aReceber ? 'prazo' : p.forma, vencimento: aReceber ? entrega : p.vencimento, parcelas: aReceber ? 1 : p.parcelas,
        parceiro_id: d.cliente_id, doc_tipo: 'venda', doc_id: r.insertId, categoria: 'Vendas', data,
        entrada: aReceber ? 0 : p.entrada, forma_entrada: p.forma_entrada, forma_futura: aReceber ? p.forma : p.forma_futura });
    }
    return { id: r.insertId, total, negativos };
  });
};
// entregas a fazer (vendas com data de entrega ainda não entregues)
rotas['vendas:entregas'] = async () => {
  const v = await q(`SELECT v.id, v.entrega, v.total, v.obs, c.nome AS cliente FROM vendas v LEFT JOIN parceiros c ON c.id = v.cliente_id
                     WHERE v.status = 'ativa' AND v.entregue = 0 AND v.entrega IS NOT NULL ORDER BY v.entrega, v.id LIMIT 40`);
  if (!v.length) return [];
  const ids = v.map(x => x.id);
  const itens = await q('SELECT i.venda_id, p.nome, i.quantidade, p.unidade FROM venda_itens i JOIN produtos p ON p.id = i.produto_id WHERE i.venda_id IN (?)', [ids]);
  const abertos = await q("SELECT doc_id, SUM(valor) AS total FROM lancamentos WHERE doc_tipo = 'venda' AND status = 'aberto' AND doc_id IN (?) GROUP BY doc_id", [ids]);
  return v.map(x => ({ ...x, itens: itens.filter(i => i.venda_id === x.id).map(i => ({ nome: i.nome, quantidade: Number(i.quantidade), unidade: i.unidade })),
    a_receber: Number((abertos.find(a => a.doc_id === x.id) || {}).total || 0) }));
};
rotas['vendas:entregar'] = async (d) => {
  const r = await q("UPDATE vendas SET entregue = 1 WHERE id = ? AND status = 'ativa'", [d.id]);
  exigir(r.affectedRows, 'Venda não encontrada.');
  return true;
};
rotas['vendas:cancelar'] = async (d) => tx(async conn => { await cancelarDocumento(conn, 'venda', 'vendas', d.id); return true; });

// ---- produção
rotas['producao:listar'] = async (d = {}) => {
  const w = [], p = [];
  if (ehData(d.de)) { w.push('o.criado_em >= ?'); p.push(d.de + ' 00:00:00'); }
  if (ehData(d.ate)) { w.push('o.criado_em <= ?'); p.push(d.ate + ' 23:59:59'); }
  return q(`SELECT o.*, p.nome AS produto, p.codigo, p.unidade, u.nome AS usuario_nome FROM producoes o
            JOIN produtos p ON p.id = o.produto_id LEFT JOIN usuarios u ON u.id = o.usuario_id
            ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY o.id DESC LIMIT 500`, p);
};
rotas['producao:simular'] = async (d) => {
  const qtd = r3(num(d.quantidade));
  const itens = await q(`SELECT r.insumo_id, r.quantidade AS por_unidade, p.nome, p.unidade, p.estoque, p.custo_medio
                         FROM receitas r JOIN produtos p ON p.id = r.insumo_id WHERE r.produto_id = ? ORDER BY p.nome`, [d.produto_id]);
  const linhas = itens.map(i => {
    const necessario = r3(i.por_unidade * qtd);
    return { insumo_id: i.insumo_id, nome: i.nome, unidade: i.unidade, necessario, disponivel: Number(i.estoque), ok: Number(i.estoque) >= necessario, custo: r2(necessario * i.custo_medio) };
  });
  return { itens: linhas, custo_total: r2(linhas.reduce((s, l) => s + l.custo, 0)), possivel: linhas.length > 0 && linhas.every(l => l.ok) };
};
rotas['producao:executar'] = async (d) => {
  const qtd = r3(num(d.quantidade));
  exigir(d.produto_id && qtd > 0, 'Escolha o produto e informe a quantidade.');
  return tx(async conn => {
    const [pr] = await conn.query('SELECT id, nome, tipo, ativo FROM produtos WHERE id = ? FOR UPDATE', [d.produto_id]);
    exigir(pr[0] && pr[0].tipo === 'produto_acabado' && pr[0].ativo, 'Escolha um produto ativo.');
    const [ficha] = await conn.query('SELECT insumo_id, quantidade FROM receitas WHERE produto_id = ?', [d.produto_id]);
    exigir(ficha.length, `"${pr[0].nome}" não tem receita. Cadastre a receita em Produtos e estoque.`);
    const [o] = await conn.query('INSERT INTO producoes (produto_id, quantidade, obs, usuario_id) VALUES (?,?,?,?)', [d.produto_id, qtd, txt(d.obs) || null, sessao.id]);
    let custoTotal = 0;
    for (const f of ficha) {
      const necessario = r3(f.quantidade * qtd);
      const m = await movimentar(conn, { produto_id: f.insumo_id, tipo: 'saida', origem: 'producao_consumo', quantidade: necessario, doc_tipo: 'producao', doc_id: o.insertId });
      custoTotal += necessario * m.custoAntes;
    }
    custoTotal = r2(custoTotal);
    await movimentar(conn, { produto_id: d.produto_id, tipo: 'entrada', origem: 'producao_entrada', quantidade: qtd, custo_unit: custoTotal / qtd, doc_tipo: 'producao', doc_id: o.insertId });
    await conn.query('UPDATE producoes SET custo_total = ? WHERE id = ?', [custoTotal, o.insertId]);
    return { id: o.insertId, custo_total: custoTotal };
  });
};
rotas['producao:cancelar'] = async (d) => tx(async conn => { await cancelarDocumento(conn, 'producao', 'producoes', d.id); return true; });

// ---- financeiro
rotas['fin:listar'] = async (d = {}) => {
  const w = ['l.tipo = ?'], p = [d.tipo === 'pagar' ? 'pagar' : 'receber'];
  if (d.situacao === 'vencido') w.push("l.status = 'aberto' AND l.vencimento < CURDATE()");
  else if (d.situacao === 'aberto') w.push("l.status = 'aberto'");
  else if (d.situacao === 'pago') w.push("l.status = 'pago'");
  else if (d.situacao === 'cancelado') w.push("l.status = 'cancelado'");
  else w.push("l.status <> 'cancelado'");
  if (ehData(d.de)) { w.push('l.vencimento >= ?'); p.push(d.de); }
  if (ehData(d.ate)) { w.push('l.vencimento <= ?'); p.push(d.ate); }
  if (d.busca) { w.push('(l.descricao LIKE ? OR pa.nome LIKE ?)'); p.push(like(d.busca), like(d.busca)); }
  return q(`SELECT l.*, pa.nome AS parceiro, (l.status = 'aberto' AND l.vencimento < CURDATE()) AS vencido
            FROM lancamentos l LEFT JOIN parceiros pa ON pa.id = l.parceiro_id
            WHERE ${w.join(' AND ')} ORDER BY l.vencimento, l.id LIMIT 1000`, p);
};
rotas['fin:salvar'] = async (d) => {
  const tipo = d.tipo === 'pagar' ? 'pagar' : 'receber', descricao = txt(d.descricao, 200), valor = r2(num(d.valor));
  exigir(descricao, 'Informe a descrição.');
  exigir(valor > 0, 'O valor precisa ser maior que zero.');
  exigir(ehData(d.vencimento), 'Informe o vencimento.');
  if (d.id) {
    const [l] = await q('SELECT doc_tipo, status FROM lancamentos WHERE id = ?', [d.id]);
    exigir(l && !l.doc_tipo, 'Lançamentos gerados por compras e vendas não podem ser editados.');
    exigir(l.status === 'aberto', 'Só é possível editar lançamentos em aberto.');
    await q('UPDATE lancamentos SET descricao=?, categoria=?, valor=?, vencimento=?, parceiro_id=? WHERE id=?', [descricao, txt(d.categoria, 40) || null, valor, d.vencimento, d.parceiro_id || null, d.id]);
    return { id: d.id };
  }
  const r = await q("INSERT INTO lancamentos (tipo, descricao, categoria, valor, vencimento, status, parceiro_id, usuario_id) VALUES (?,?,?,?,?, 'aberto', ?, ?)",
    [tipo, descricao, txt(d.categoria, 40) || (tipo === 'receber' ? 'Outras receitas' : 'Outras despesas'), valor, d.vencimento, d.parceiro_id || null, sessao.id]);
  return { id: r.insertId };
};
rotas['fin:baixar'] = async (d) => {
  const data = ehData(d.data) ? d.data : hoje();
  const forma = FORMAS.filter(f => f !== 'prazo').includes(d.forma) ? d.forma : 'dinheiro';
  const r = await q("UPDATE lancamentos SET status = 'pago', pago_em = ?, forma = ? WHERE id = ? AND status = 'aberto'", [data, forma, d.id]);
  exigir(r.affectedRows, 'Este lançamento não está em aberto.');
  return true;
};
rotas['fin:cancelar'] = async (d) => {
  const [l] = await q('SELECT doc_tipo, status FROM lancamentos WHERE id = ?', [d.id]);
  exigir(l && l.status === 'aberto', 'Só é possível cancelar lançamentos em aberto.');
  exigir(!l.doc_tipo, 'Para cancelar um lançamento de compra ou venda, cancele o documento de origem.');
  await q("UPDATE lancamentos SET status = 'cancelado' WHERE id = ?", [d.id]);
  return true;
};
rotas['fin:reabrir'] = async (d) => {
  const r = await q("UPDATE lancamentos SET status = 'aberto', pago_em = NULL WHERE id = ? AND status = 'pago'", [d.id]);
  exigir(r.affectedRows, 'Este lançamento não está pago.');
  return true;
};
async function fluxo(de, ate) {
  const ini = ehData(de) ? de : hoje().slice(0, 8) + '01', fim = ehData(ate) ? ate : hoje();
  const [ab] = await q("SELECT COALESCE(SUM(CASE WHEN tipo='receber' THEN valor ELSE -valor END),0) AS s FROM lancamentos WHERE status='pago' AND pago_em < ?", [ini]);
  const dias = await q(`SELECT pago_em AS dia,
      SUM(CASE WHEN tipo='receber' THEN valor ELSE 0 END) AS entradas, SUM(CASE WHEN tipo='pagar' THEN valor ELSE 0 END) AS saidas
    FROM lancamentos WHERE status='pago' AND pago_em BETWEEN ? AND ? GROUP BY pago_em ORDER BY pago_em`, [ini, fim]);
  let saldo = Number(ab.s);
  const linhas = dias.map(x => { saldo = r2(saldo + Number(x.entradas) - Number(x.saidas)); return { ...x, saldo }; });
  return { saldo_inicial: r2(ab.s), linhas, saldo_final: saldo };
}
rotas['fin:fluxo'] = async (d = {}) => fluxo(d.de, d.ate);

// ---- painel
rotas['painel:resumo'] = async () => {
  const mesIni = hoje().slice(0, 8) + '01';
  const [v] = await q("SELECT COALESCE(SUM(total),0) AS total, COUNT(*) AS qtd FROM vendas WHERE status='ativa' AND criado_em >= ?", [mesIni + ' 00:00:00']);
  const fin = await q(`SELECT tipo,
      COALESCE(SUM(CASE WHEN status='aberto' THEN valor END),0) AS aberto,
      COALESCE(SUM(CASE WHEN status='aberto' AND vencimento < CURDATE() THEN valor END),0) AS vencido,
      COALESCE(SUM(CASE WHEN status='aberto' AND vencimento < CURDATE() THEN 1 END),0) AS qtd_vencidos
    FROM lancamentos GROUP BY tipo`);
  const [cx] = await q("SELECT COALESCE(SUM(CASE WHEN tipo='receber' THEN valor ELSE -valor END),0) AS s FROM lancamentos WHERE status='pago' AND pago_em >= ?", [mesIni]);
  const [saldoGeral] = await q("SELECT COALESCE(SUM(CASE WHEN tipo='receber' THEN valor ELSE -valor END),0) AS s FROM lancamentos WHERE status='pago'");
  const baixo = await q(`SELECT id, codigo, nome, unidade, tipo, estoque, estoque_minimo FROM produtos
                         WHERE ativo = 1 AND estoque_minimo > 0 AND estoque <= estoque_minimo ORDER BY (estoque * 1.0 / estoque_minimo) ASC LIMIT 12`);
  const valorEst = await q('SELECT tipo, COALESCE(SUM(estoque * custo_medio),0) AS valor FROM produtos WHERE ativo = 1 GROUP BY tipo');
  const proximos = await q(`SELECT l.id, l.tipo, l.descricao, l.valor, l.vencimento, (l.vencimento < CURDATE()) AS vencido, pa.nome AS parceiro
    FROM lancamentos l LEFT JOIN parceiros pa ON pa.id = l.parceiro_id
    WHERE l.status = 'aberto' AND l.vencimento <= DATE_ADD(CURDATE(), INTERVAL 7 DAY) ORDER BY l.vencimento LIMIT 10`);
  const vendas7 = await q(`SELECT DATE(criado_em) AS dia, SUM(total) AS total FROM vendas
    WHERE status='ativa' AND criado_em >= DATE_SUB(CURDATE(), INTERVAL 6 DAY) GROUP BY DATE(criado_em)`);
  const ultimas = await q(`SELECT m.id, m.tipo, m.origem, m.quantidade, m.criado_em, p.nome AS produto, p.unidade
    FROM movimentacoes m JOIN produtos p ON p.id = m.produto_id ORDER BY m.id DESC LIMIT 8`);
  const [{ np }] = await q('SELECT COUNT(*) AS np FROM produtos');
  const [{ nc }] = await q('SELECT COUNT(*) AS nc FROM compras');
  const [{ nv }] = await q('SELECT COUNT(*) AS nv FROM vendas');
  const f = t => fin.find(x => x.tipo === t) || { aberto: 0, vencido: 0, qtd_vencidos: 0 };
  return {
    total_produtos: Number(np), total_compras: Number(nc), total_vendas: Number(nv),
    hoje: hoje(), vendas_mes: Number(v.total), qtd_vendas_mes: Number(v.qtd),
    receber: f('receber'), pagar: f('pagar'), caixa_mes: Number(cx.s), caixa_total: Number(saldoGeral.s),
    baixo, valor_estoque: valorEst, proximos, vendas7, ultimas
  };
};

// ---- dashboard completo (vendas, recebimentos e despesas)
async function resumoAberto(tipo) {
  const h = hoje(), h7 = addDias(h, 7), h30 = addDias(h, 30), m30 = addDias(h, -30), m60 = addDias(h, -60);
  const [r] = await q(`SELECT COALESCE(SUM(valor),0) AS aberto, COUNT(*) AS qtd,
      COALESCE(SUM(CASE WHEN vencimento < ? THEN valor END),0) AS vencido,
      COALESCE(SUM(CASE WHEN vencimento < ? THEN 1 END),0) AS qtd_vencido,
      COALESCE(SUM(CASE WHEN vencimento >= ? AND vencimento <= ? THEN valor END),0) AS vence7,
      COALESCE(SUM(CASE WHEN vencimento >= ? AND vencimento <= ? THEN valor END),0) AS vence30,
      COALESCE(SUM(CASE WHEN vencimento < ? AND vencimento >= ? THEN valor END),0) AS atraso30,
      COALESCE(SUM(CASE WHEN vencimento < ? AND vencimento >= ? THEN valor END),0) AS atraso60,
      COALESCE(SUM(CASE WHEN vencimento < ? THEN valor END),0) AS atraso90
    FROM lancamentos WHERE tipo = ? AND status = 'aberto'`,
    [h, h, h, h7, h, h30, h, m30, m30, m60, m60, tipo]);
  const o = {}; Object.entries(r).forEach(([k, v]) => { o[k] = Number(v); });
  return o;
}
const numerar = linhas => linhas.map(l => { const o = { ...l }; for (const k of Object.keys(o)) if (/^(total|qtd|n|valor|receita|lucro|dias)$/.test(k)) o[k] = Number(o[k]); return o; });

rotas['painel:completo'] = async (d = {}) => {
  let de = ehData(d.de) ? d.de : hoje().slice(0, 8) + '01', ate = ehData(d.ate) ? d.ate : hoje();
  if (de > ate) [de, ate] = [ate, de];
  const dias = difDias(de, ate) + 1;
  exigir(dias <= 800, 'Escolha um período de até 800 dias.');
  const pAte = addDias(de, -1), pDe = addDias(de, -dias);
  const ini = de + ' 00:00:00', fim = ate + ' 23:59:59', pIni = pDe + ' 00:00:00', pFim = pAte + ' 23:59:59';
  const corte = dias > 92 ? 7 : 10; // agrupa por mês quando o período é longo
  const um = async (sql, p) => (await q(sql, p))[0];

  const [vTot, vAnt, vLucro, vSerie, vForma, vProd, vCli] = await Promise.all([
    um(`SELECT COUNT(*) AS qtd, COALESCE(SUM(total),0) AS total, COALESCE(SUM(desconto),0) AS desconto, COALESCE(SUM(acrescimo),0) AS acrescimo
        FROM vendas WHERE status = 'ativa' AND criado_em BETWEEN ? AND ?`, [ini, fim]),
    um("SELECT COUNT(*) AS qtd, COALESCE(SUM(total),0) AS total FROM vendas WHERE status = 'ativa' AND criado_em BETWEEN ? AND ?", [pIni, pFim]),
    um(`SELECT COALESCE(SUM(i.quantidade * (i.preco_unit - i.custo_unit)),0) AS bruto FROM venda_itens i JOIN vendas v ON v.id = i.venda_id
        WHERE v.status = 'ativa' AND v.criado_em BETWEEN ? AND ?`, [ini, fim]),
    q(`SELECT SUBSTR(criado_em, 1, ${corte}) AS dia, SUM(total) AS total, COUNT(*) AS qtd FROM vendas
        WHERE status = 'ativa' AND criado_em BETWEEN ? AND ? GROUP BY 1 ORDER BY 1`, [ini, fim]),
    q("SELECT p.forma, COUNT(*) AS qtd, SUM(p.valor) AS total FROM venda_pagamentos p JOIN vendas v ON v.id = p.venda_id WHERE v.status = 'ativa' AND v.criado_em BETWEEN ? AND ? GROUP BY p.forma ORDER BY total DESC", [ini, fim]),
    q(`SELECT p.id, p.nome, p.unidade, SUM(i.quantidade) AS qtd, SUM(i.quantidade * i.preco_unit) AS receita, SUM(i.quantidade * (i.preco_unit - i.custo_unit)) AS lucro
        FROM venda_itens i JOIN vendas v ON v.id = i.venda_id JOIN produtos p ON p.id = i.produto_id
        WHERE v.status = 'ativa' AND v.criado_em BETWEEN ? AND ? GROUP BY p.id, p.nome, p.unidade ORDER BY receita DESC LIMIT 8`, [ini, fim]),
    q(`SELECT COALESCE(c.nome, 'Consumidor') AS nome, COUNT(*) AS qtd, SUM(v.total) AS total FROM vendas v LEFT JOIN parceiros c ON c.id = v.cliente_id
        WHERE v.status = 'ativa' AND v.criado_em BETWEEN ? AND ? GROUP BY c.id, c.nome ORDER BY total DESC LIMIT 6`, [ini, fim])
  ]);

  const pagoSql = tipo => `SELECT COUNT(*) AS qtd, COALESCE(SUM(valor),0) AS total FROM lancamentos WHERE tipo = '${tipo}' AND status = 'pago' AND pago_em BETWEEN ? AND ?`;
  const serieSql = tipo => `SELECT SUBSTR(pago_em, 1, ${corte}) AS dia, SUM(valor) AS total FROM lancamentos
        WHERE tipo = '${tipo}' AND status = 'pago' AND pago_em BETWEEN ? AND ? GROUP BY 1 ORDER BY 1`;
  const formaSql = tipo => `SELECT COALESCE(forma, 'outros') AS forma, SUM(valor) AS total FROM lancamentos
        WHERE tipo = '${tipo}' AND status = 'pago' AND pago_em BETWEEN ? AND ? GROUP BY forma ORDER BY total DESC`;
  const proxSql = `SELECT l.id, l.descricao, l.valor, l.vencimento, l.categoria, pa.nome AS parceiro FROM lancamentos l
        LEFT JOIN parceiros pa ON pa.id = l.parceiro_id WHERE l.tipo = ? AND l.status = 'aberto' ORDER BY l.vencimento, l.id LIMIT 8`;

  const [rRec, rRecAnt, rRecSerie, rRecForma, aReceber, proxRec, devedores,
    dPago, dPagoAnt, dSerie, dCateg, aPagar, proxPag, fornecedores, compras, dOper] = await Promise.all([
    um(pagoSql('receber'), [de, ate]), um(pagoSql('receber'), [pDe, pAte]), q(serieSql('receber'), [de, ate]), q(formaSql('receber'), [de, ate]),
    resumoAberto('receber'), q(proxSql, ['receber']),
    q(`SELECT COALESCE(pa.nome, '—') AS nome, SUM(l.valor) AS total FROM lancamentos l LEFT JOIN parceiros pa ON pa.id = l.parceiro_id
        WHERE l.tipo = 'receber' AND l.status = 'aberto' GROUP BY pa.id, pa.nome ORDER BY total DESC LIMIT 6`),
    um(pagoSql('pagar'), [de, ate]), um(pagoSql('pagar'), [pDe, pAte]), q(serieSql('pagar'), [de, ate]),
    q(`SELECT COALESCE(categoria, 'Sem categoria') AS categoria, COUNT(*) AS qtd, SUM(valor) AS total FROM lancamentos
        WHERE tipo = 'pagar' AND status = 'pago' AND pago_em BETWEEN ? AND ? GROUP BY categoria ORDER BY total DESC`, [de, ate]),
    resumoAberto('pagar'), q(proxSql, ['pagar']),
    q(`SELECT COALESCE(f.nome, 'Sem fornecedor') AS nome, COUNT(*) AS qtd, SUM(c.total) AS total FROM compras c LEFT JOIN parceiros f ON f.id = c.fornecedor_id
        WHERE c.status = 'ativa' AND c.criado_em BETWEEN ? AND ? GROUP BY f.id, f.nome ORDER BY total DESC LIMIT 6`, [ini, fim]),
    um("SELECT COUNT(*) AS qtd, COALESCE(SUM(total),0) AS total FROM compras WHERE status = 'ativa' AND criado_em BETWEEN ? AND ?", [ini, fim]),
    um("SELECT COALESCE(SUM(valor),0) AS total FROM lancamentos WHERE tipo = 'pagar' AND status = 'pago' AND pago_em BETWEEN ? AND ? AND (doc_tipo IS NULL OR doc_tipo <> 'compra')", [de, ate])
  ]);

  const lucroBruto = r2(Number(vLucro.bruto) - Number(vTot.desconto) + Number(vTot.acrescimo));
  const operacionais = Number(dOper.total);
  const vencPeriodo = await um("SELECT COALESCE(SUM(valor),0) AS total, COUNT(*) AS qtd FROM lancamentos WHERE tipo = 'pagar' AND status = 'aberto' AND vencimento BETWEEN ? AND ?", [de, ate]);
  return {
    periodo: { de, ate, dias, anterior: { de: pDe, ate: pAte }, agrupa: corte === 7 ? 'mes' : 'dia' },
    vendas: { total: Number(vTot.total), qtd: Number(vTot.qtd), ticket: Number(vTot.qtd) ? r2(Number(vTot.total) / Number(vTot.qtd)) : 0,
      desconto: Number(vTot.desconto), acrescimo: Number(vTot.acrescimo), lucro: lucroBruto,
      anterior: { total: Number(vAnt.total), qtd: Number(vAnt.qtd) }, serie: numerar(vSerie), por_forma: numerar(vForma), top_produtos: numerar(vProd), top_clientes: numerar(vCli) },
    receb: { recebido: Number(rRec.total), qtd: Number(rRec.qtd), anterior: Number(rRecAnt.total), serie: numerar(rRecSerie), por_forma: numerar(rRecForma),
      aberto: aReceber, proximos: numerar(proxRec), devedores: numerar(devedores) },
    desp: { pago: Number(dPago.total), qtd: Number(dPago.qtd), anterior: Number(dPagoAnt.total), serie: numerar(dSerie), por_categoria: numerar(dCateg),
      aberto: aPagar, proximos: numerar(proxPag), fornecedores: numerar(fornecedores), compras_total: Number(compras.total), compras_qtd: Number(compras.qtd),
      operacionais, vencendo_periodo: Number(vencPeriodo.total) },
    resultado: { caixa: r2(Number(rRec.total) - Number(dPago.total)), lucro_bruto: lucroBruto, despesas_operacionais: operacionais, operacional: r2(lucroBruto - operacionais) }
  };
};

// ---- relatórios
const TIPOS_MOV = { compra: 'Compra', venda: 'Venda', producao_consumo: 'Consumo na produção', producao_entrada: 'Entrada da produção', ajuste: 'Ajuste', perda: 'Perda', uso_interno: 'Uso interno', inventario: 'Inventário', estorno: 'Estorno' };
rotas['rel:gerar'] = async (d) => {
  const de = ehData(d.de) ? d.de : hoje().slice(0, 8) + '01', ate = ehData(d.ate) ? d.ate : hoje();
  const periodo = `${de.split('-').reverse().join('/')} a ${ate.split('-').reverse().join('/')}`;
  switch (d.tipo) {
    case 'estoque': {
      const l = await q(`SELECT codigo, nome, CASE tipo WHEN 'materia_prima' THEN 'Matéria-prima' ELSE 'Produto' END AS tipo, unidade, estoque, estoque_minimo, custo_medio, estoque * custo_medio AS valor
                         FROM produtos WHERE ativo = 1 ORDER BY tipo DESC, nome`);
      return { titulo: 'Posição de estoque', periodo: 'Posição atual', colunas: [
        { k: 'codigo', t: 'Código' }, { k: 'nome', t: 'Produto' }, { k: 'tipo', t: 'Tipo' }, { k: 'unidade', t: 'Un.' },
        { k: 'estoque', t: 'Estoque', f: 'qtd' }, { k: 'estoque_minimo', t: 'Mínimo', f: 'qtd' }, { k: 'custo_medio', t: 'Custo médio', f: 'moeda4' }, { k: 'valor', t: 'Valor em estoque', f: 'moeda', soma: true }], linhas: l };
    }
    case 'movimentacoes': {
      const l = await q(`SELECT m.criado_em, p.codigo, p.nome, m.tipo, m.origem, m.quantidade, p.unidade, m.saldo_apos
                         FROM movimentacoes m JOIN produtos p ON p.id = m.produto_id WHERE m.criado_em BETWEEN ? AND ? ORDER BY m.id DESC`, [de + ' 00:00:00', ate + ' 23:59:59']);
      return { titulo: 'Movimentações de estoque', periodo, colunas: [
        { k: 'criado_em', t: 'Data', f: 'dt' }, { k: 'codigo', t: 'Código' }, { k: 'nome', t: 'Produto' }, { k: 'tipo', t: 'Movimento' },
        { k: 'origem', t: 'Origem' }, { k: 'quantidade', t: 'Quantidade', f: 'qtd' }, { k: 'unidade', t: 'Un.' }, { k: 'saldo_apos', t: 'Saldo', f: 'qtd' }],
        linhas: l.map(x => ({ ...x, tipo: x.tipo === 'entrada' ? 'Entrada' : 'Saída', origem: TIPOS_MOV[x.origem] || x.origem })) };
    }
    case 'vendas': {
      const l = await q(`SELECT v.id, v.criado_em, COALESCE(c.nome,'Consumidor') AS cliente, CASE v.forma WHEN 'misto' THEN 'Várias formas' ELSE v.forma END AS forma, v.subtotal, v.desconto, v.total,
          (SELECT COALESCE(SUM(i.quantidade*(i.preco_unit-i.custo_unit)),0) FROM venda_itens i WHERE i.venda_id=v.id) - v.desconto + v.acrescimo AS lucro
        FROM vendas v LEFT JOIN parceiros c ON c.id = v.cliente_id WHERE v.status='ativa' AND v.criado_em BETWEEN ? AND ? ORDER BY v.id`, [de + ' 00:00:00', ate + ' 23:59:59']);
      return { titulo: 'Vendas por período', periodo, colunas: [
        { k: 'id', t: 'Nº' }, { k: 'criado_em', t: 'Data', f: 'dt' }, { k: 'cliente', t: 'Cliente' }, { k: 'forma', t: 'Pagamento' },
        { k: 'subtotal', t: 'Subtotal', f: 'moeda', soma: true }, { k: 'desconto', t: 'Desconto', f: 'moeda', soma: true }, { k: 'total', t: 'Total', f: 'moeda', soma: true }, { k: 'lucro', t: 'Lucro bruto', f: 'moeda', soma: true }], linhas: l };
    }
    case 'vendas_produto': {
      const l = await q(`SELECT p.codigo, p.nome, SUM(i.quantidade) AS quantidade, p.unidade, SUM(i.quantidade*i.preco_unit) AS receita, SUM(i.quantidade*(i.preco_unit-i.custo_unit)) AS lucro
        FROM venda_itens i JOIN vendas v ON v.id = i.venda_id JOIN produtos p ON p.id = i.produto_id
        WHERE v.status='ativa' AND v.criado_em BETWEEN ? AND ? GROUP BY p.id, p.codigo, p.nome, p.unidade ORDER BY receita DESC`, [de + ' 00:00:00', ate + ' 23:59:59']);
      return { titulo: 'Vendas por produto', periodo, colunas: [
        { k: 'codigo', t: 'Código' }, { k: 'nome', t: 'Produto' }, { k: 'quantidade', t: 'Quantidade', f: 'qtd' }, { k: 'unidade', t: 'Un.' },
        { k: 'receita', t: 'Receita', f: 'moeda', soma: true }, { k: 'lucro', t: 'Lucro bruto', f: 'moeda', soma: true }], linhas: l };
    }
    case 'despesas': {
      const l = await q(`SELECT COALESCE(categoria,'Sem categoria') AS categoria, COUNT(*) AS qtd, SUM(valor) AS total FROM lancamentos
        WHERE tipo='pagar' AND status='pago' AND pago_em BETWEEN ? AND ? GROUP BY categoria ORDER BY total DESC`, [de, ate]);
      return { titulo: 'Despesas por categoria', periodo, colunas: [
        { k: 'categoria', t: 'Categoria' }, { k: 'qtd', t: 'Lançamentos' }, { k: 'total', t: 'Total pago', f: 'moeda', soma: true }], linhas: l };
    }
    case 'compras': {
      const l = await q(`SELECT c.id, c.criado_em, COALESCE(f.nome,'Sem fornecedor') AS fornecedor, c.forma, c.total FROM compras c
        LEFT JOIN parceiros f ON f.id = c.fornecedor_id WHERE c.status='ativa' AND c.criado_em BETWEEN ? AND ? ORDER BY c.id`, [de + ' 00:00:00', ate + ' 23:59:59']);
      return { titulo: 'Compras por período', periodo, colunas: [
        { k: 'id', t: 'Nº' }, { k: 'criado_em', t: 'Data', f: 'dt' }, { k: 'fornecedor', t: 'Fornecedor' }, { k: 'forma', t: 'Pagamento' }, { k: 'total', t: 'Total', f: 'moeda', soma: true }], linhas: l };
    }
    case 'producao': {
      const l = await q(`SELECT o.id, o.criado_em, p.nome, o.quantidade, p.unidade, o.custo_total, o.custo_total * 1.0 / o.quantidade AS custo_unit
        FROM producoes o JOIN produtos p ON p.id = o.produto_id WHERE o.status='concluida' AND o.criado_em BETWEEN ? AND ? ORDER BY o.id`, [de + ' 00:00:00', ate + ' 23:59:59']);
      return { titulo: 'Produção por período', periodo, colunas: [
        { k: 'id', t: 'Ordem' }, { k: 'criado_em', t: 'Data', f: 'dt' }, { k: 'nome', t: 'Produto' }, { k: 'quantidade', t: 'Quantidade', f: 'qtd' }, { k: 'unidade', t: 'Un.' },
        { k: 'custo_total', t: 'Custo total', f: 'moeda', soma: true }, { k: 'custo_unit', t: 'Custo unitário', f: 'moeda4' }], linhas: l };
    }
    case 'fluxo': {
      const f = await fluxo(de, ate);
      return { titulo: 'Fluxo de caixa', periodo: `${periodo} — saldo inicial ${f.saldo_inicial.toFixed(2).replace('.', ',')}`, colunas: [
        { k: 'dia', t: 'Dia', f: 'data' }, { k: 'entradas', t: 'Entradas', f: 'moeda', soma: true }, { k: 'saidas', t: 'Saídas', f: 'moeda', soma: true }, { k: 'saldo', t: 'Saldo acumulado', f: 'moeda' }], linhas: f.linhas };
    }
    case 'inadimplencia': {
      const l = await q(`SELECT COALESCE(pa.nome,'—') AS cliente, l.descricao, l.vencimento, DATEDIFF(CURDATE(), l.vencimento) AS dias, l.valor
        FROM lancamentos l LEFT JOIN parceiros pa ON pa.id = l.parceiro_id WHERE l.tipo='receber' AND l.status='aberto' AND l.vencimento < CURDATE() ORDER BY l.vencimento`);
      return { titulo: 'Contas a receber vencidas', periodo: 'Posição atual', colunas: [
        { k: 'cliente', t: 'Cliente' }, { k: 'descricao', t: 'Descrição' }, { k: 'vencimento', t: 'Vencimento', f: 'data' }, { k: 'dias', t: 'Dias em atraso' }, { k: 'valor', t: 'Valor', f: 'moeda', soma: true }], linhas: l };
    }
    default: throw new Error('Relatório desconhecido.');
  }
};

// ---- backup (admin)
rotas['backup:gerar'] = async () => db.gerarBackup();
rotas['backup:listar'] = async () => ({ pasta: db.pastaBackup(), arquivos: db.listarBackups() });
rotas['backup:dbf'] = async (d) => {
  exigir(String(d.pasta || '').length > 1, 'Escolha a pasta onde salvar.');
  return db.exportarDbf(d.pasta);
};
rotas['backup:restaurar'] = async (d) => {
  exigir(/\.(sql|db)$/i.test(String(d.arquivo || '')), 'Escolha um arquivo de backup (.db ou .sql).');
  await db.restaurarBackup(d.arquivo);
  sessao = null; // os usuários podem ter mudado: pede login de novo
  return true;
};

// ---------------------------------------------------------------- despacho
async function chamar(canal, dados) {
  const fn = rotas[canal];
  if (!fn) throw new Error(`Operação desconhecida: ${canal}`);
  if (!PUBLICAS.has(canal) && canal !== 'auth:sair') {
    if (!sessao) throw new Error('Sessão expirada. Entre novamente.');
  }
  if (ADMIN.has(canal)) exigir(sessao && sessao.perfil === 'admin', 'Apenas administradores podem fazer isto.');
  if (!canal.startsWith('db:') && !canal.startsWith('armazenamento:') && !db.status().conectado) throw new Error(db.status().erro || 'Sem conexão com o banco de dados.');
  try {
    return await fn(dados || {}, sessao);
  } catch (e) {
    if (e && typeof e.code === 'string') throw new Error(db.traduzirErroDB(e));
    throw e;
  }
}

module.exports = { chamar, sessaoAtual: () => sessao };
