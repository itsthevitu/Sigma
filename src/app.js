/* Inicialização: tema, barra de título, onde guardar os dados, login, menu e navegação */
const MENU = [
  { itens: [['painel', 'Início', 'painel'], ['dashboard', 'Dashboard', 'dashboard']] },
  { grupo: 'Dia a dia', itens: [['vendas', 'Vendas', 'venda'], ['compras', 'Compras', 'entrada']] },
  { grupo: 'Estoque', itens: [['produtos', 'Produtos e estoque', 'caixa'], ['balanco', 'Balanço', 'balanco'], ['producao', 'Produzir', 'fabrica', false, true], ['movimentos', 'Histórico do estoque', 'setas']] },
  { grupo: 'Cadastros', itens: [['clientes', 'Clientes', 'pessoas'], ['fornecedores', 'Fornecedores', 'pessoas']] },
  { grupo: 'Financeiro', itens: [['receber', 'Contas a receber', 'receber'], ['pagar', 'Contas a pagar', 'pagar'], ['fluxo', 'Caixa', 'fluxo']] },
  { itens: [['relatorios', 'Relatórios', 'relatorio']] },
  // item: [id, rótulo, ícone, só administrador, só quem produz]
  { grupo: 'Sistema', itens: [['usuarios', 'Usuários', 'usuarios', true], ['config', 'Configurações', 'config']] }
];

const ehAdmin = () => Estado.usuario && Estado.usuario.perfil === 'admin';
let telaAtual = null, tokenNavegacao = 0;

// ---------------------------------------------------------------- tema
function aplicarTema(escuro) {
  document.documentElement.dataset.tema = escuro ? 'escuro' : 'claro';
  try { localStorage.setItem('sigma_tema', escuro ? 'escuro' : 'claro'); } catch (_) {}
  window.sigma.tema(escuro);
  aplicarCores();
}
function iniciarTema() {
  let t = null;
  try { t = localStorage.getItem('sigma_tema'); } catch (_) {}
  aplicarTema(t ? t === 'escuro' : matchMedia('(prefers-color-scheme: dark)').matches);
  $('#btnTema').addEventListener('click', () => aplicarTema(document.documentElement.dataset.tema !== 'escuro'));
}

// ---------------------------------------------------------------- barra de título
function iniciarBarraTitulo() {
  $('#btnMin').addEventListener('click', () => window.sigma.janela('minimizar'));
  $('#btnMax').addEventListener('click', () => window.sigma.janela('maximizar'));
  $('#btnFechar').addEventListener('click', () => window.sigma.janela('fechar'));
  const estado = max => document.body.classList.toggle('janela-max', !!max);
  window.sigma.ouvir('janela:estado', estado);
  window.sigma.janelaMaximizada().then(estado).catch(() => {});
}

// ---------------------------------------------------------------- progresso da atualização
function progresso(texto, pct) {
  $('#progressoAtualizacao').hidden = false;
  $('#progTexto').textContent = texto;
  const barra = $('#progBarra');
  barra.classList.toggle('indeterminado', pct == null);
  if (pct != null) barra.style.width = pct + '%';
  $('#progPct').textContent = pct == null ? '' : pct + '%';
}
const mb = n => (n / 1048576).toFixed(1).replace('.', ',');
function iniciarAtualizacao() {
  window.sigma.ouvir('atualizacao:iniciando', () => progresso('Preparando a atualização…', null));
  window.sigma.ouvir('atualizacao:erro', () => { $('#progressoAtualizacao').hidden = true; });
  window.sigma.ouvir('atualizacao:progresso', p => {
    if (p.fase === 'abrindo') return progresso('Abrindo o instalador…', 100);
    const pct = p.total ? Math.min(100, Math.round(p.recebido / p.total * 100)) : null;
    progresso(p.total ? `Baixando a atualização… ${mb(p.recebido)} de ${mb(p.total)} MB` : `Baixando a atualização… ${mb(p.recebido)} MB`, pct);
  });
}

// ---------------------------------------------------------------- telas de entrada (uma tela por vez)
function mostrar(qual) {
  const alvo = { conexao: $('#telaConexao'), login: $('#telaLogin'), app: $('#app') };
  $('#telaConexao').hidden = qual !== 'conexao';
  $('#telaLogin').hidden = qual !== 'login';
  $('#app').hidden = qual !== 'app';
  $('#tbUsuario').textContent = '';
  $('#tbTela').textContent = '';
  if (alvo[qual]) animar(alvo[qual].firstElementChild || alvo[qual]);
}

const marca = sub => h('div', { class: 'marca' }, logoSigma(40), h('div', {}, h('h1', {}, 'Sigma'), h('p', { class: 'suave' }, sub)));
const passos = (n, total) => h('div', { class: 'passos-entrada' }, Array.from({ length: total }, (_, i) => h('i', { class: i < n ? 'on' : '' })));

// Onde os dados ficam: neste computador (arquivo) ou em um banco de dados MySQL
function seletorArmazenamento(modo, aoTrocar) {
  const opcoes = [['local', 'Neste computador', 'Mais simples. Não precisa instalar nada.'], ['mysql', 'Banco de dados', 'MySQL. Para usar em mais de um computador.']];
  return h('div', {}, h('div', { class: 'rotulo-bloco' }, 'Onde guardar os dados?'),
    h('div', { class: 'escolhas duas' }, opcoes.map(([id, t, d]) => h('button', { type: 'button', class: 'escolha' + (id === modo ? ' ativa' : ''), onclick: async () => {
      if (id === modo) return;
      try { aoTrocar(id, await chamar('armazenamento:definir', { modo: id })); } catch (e) { falha(e); }
    } }, h('b', {}, t), h('span', {}, d)))));
}

// falha ao conectar no início: mostra o formulário do MySQL ou volta para guardar neste computador
async function telaConexao(motivo) {
  mostrar('conexao');
  const cfg = await chamar('db:config-ler');
  $('#telaConexao').replaceChildren(h('div', { class: 'cartao-entrada largo' },
    marca('Conectar ao banco de dados'),
    motivo ? h('div', { class: 'erro-box' }, motivo) : h('p', { class: 'suave' }, 'Informe os dados do servidor MySQL. As tabelas são criadas automaticamente.'),
    formularioConexao(cfg, async () => { await aposConexao(); }),
    h('button', { type: 'button', class: 'btn sec cheio', onclick: async () => {
      try { await chamar('armazenamento:definir', { modo: 'local' }); await aposConexao(); } catch (e) { falha(e); }
    } }, 'Prefiro guardar neste computador')));
}

// Configuração aberta a partir do login: só o armazenamento
async function telaConfigEntrada(mensagem) {
  mostrar('conexao');
  const st = await chamar('armazenamento:estado');
  const cartao = h('div', { class: 'cartao-entrada largo' }, marca('Configuração'),
    seletorArmazenamento(st.modo, (id, novo) => { if (!novo.conectado && id === 'mysql') return telaConexao(novo.erro); telaConfigEntrada(id === 'local' ? 'Os dados agora ficam neste computador.' : 'Conectado ao banco de dados.'); }),
    mensagem ? h('div', { class: 'ok-box' }, mensagem) : null,
    st.modo === 'local' ? h('p', { class: 'suave' }, `Arquivo dos dados: ${st.arquivo || ''}`) : null);
  if (st.modo === 'mysql') cartao.append(formularioConexao(await chamar('db:config-ler'), async () => telaConfigEntrada('Conexão salva e funcionando.')));
  cartao.append(h('div', { class: 'acoes-entrada' }, h('button', { type: 'button', class: 'btn sec', onclick: () => aposConexao().catch(e => telaConexao(e.message)) }, '← Voltar ao login')));
  $('#telaConexao').replaceChildren(cartao);
}

async function aposConexao() { telaLogin(); }

// ---- tela 1: login
async function telaLogin() {
  mostrar('login');
  try { Estado.publica = await chamar('config:publica'); } catch (_) { Estado.publica = null; }
  const erro = h('p', { class: 'msg-erro', role: 'alert' });
  const salvo = await window.sigma.login.ler().catch(() => null);
  const u = entrada('text', { required: true, value: salvo ? salvo.usuario : '', autocomplete: 'username' });
  const s = entrada('password', { required: true, value: salvo ? salvo.senha : '', autocomplete: 'current-password' });
  const lembrar = entrada('checkbox'); lembrar.checked = !!salvo;
  const btn = h('button', { type: 'submit', class: 'btn cheio' }, 'Entrar');
  const raiz = $('#telaLogin');
  raiz.replaceChildren(
    h('form', { class: 'cartao-entrada', onsubmit: async e => {
      e.preventDefault(); erro.textContent = ''; btn.disabled = true;
      try {
        Estado.usuario = await chamar('auth:login', { usuario: u.value, senha: s.value });
        if (lembrar.checked) await window.sigma.login.salvar(u.value.toLowerCase(), s.value); else await window.sigma.login.limpar();
        await carregarConfig();
        iniciarApp();
      } catch (err) { erro.textContent = err.message; btn.disabled = false; }
    } },
      logoEmpresa('login', 64) ? h('div', { class: 'logo-login' }, logoEmpresa('login', 64), Estado.publica && Estado.publica.empresa ? h('b', {}, Estado.publica.empresa) : null) : null,
      marca('Entre para continuar'), campo('Usuário', u), campo('Senha', s),
      h('label', { class: 'check-login' }, lembrar, 'Salvar login neste computador'),
      btn, erro,
      h('button', { type: 'button', class: 'btn sec cheio', onclick: () => telaCadastro() }, 'Primeiro acesso — cadastrar')),
    h('button', { type: 'button', class: 'btn sec btn-config-login', onclick: () => rodar(null, () => telaConfigEntrada()) }, icone('config'), 'Configuração'));
  (salvo && salvo.usuario ? s : u).focus();
}

// ---- tela 2: cadastro (nome, empresa, ramo)
let cadastroEmAndamento = { nome: '', empresa: '', ramo: 'personalizados', produz: true, usuario: '', senha: '' };
function telaCadastro() {
  mostrar('login');
  const dados = cadastroEmAndamento;
  const erro = h('p', { class: 'msg-erro', role: 'alert' });
  const n = entrada('text', { required: true, maxlength: 120, value: dados.nome, placeholder: 'Seu nome' });
  const emp = entrada('text', { required: true, maxlength: 120, value: dados.empresa, placeholder: 'Nome da empresa' });
  const u = entrada('text', { required: true, maxlength: 60, value: dados.usuario, autocomplete: 'off', placeholder: 'ex.: maria' });
  const s = entrada('password', { required: true, minlength: 6, value: dados.senha });
  const s2 = entrada('password', { required: true, minlength: 6, value: dados.senha });
  const produz = entrada('checkbox'); produz.checked = dados.produz;
  const ramo = escolhaRamo(id => { dados.ramo = id; produz.checked = RAMOS[id].producao; }, dados.ramo);
  $('#telaLogin').replaceChildren(h('form', { class: 'cartao-entrada largo', autocomplete: 'off', onsubmit: e => {
    e.preventDefault();
    if (s.value !== s2.value) { erro.textContent = 'As senhas não conferem.'; return; }
    Object.assign(dados, { nome: n.value, empresa: emp.value, usuario: u.value, senha: s.value, produz: produz.checked, ramo: ramo.valor() });
    telaArmazenamento();
  } },
    passos(1, 2), marca('Primeiro acesso'),
    h('div', { class: 'linha-campos dois' }, campo('Seu nome', n), campo('Nome da empresa', emp)),
    h('div', { class: 'linha-campos' }, campo('Usuário de login', u), campo('Senha', s, 'Mínimo de 6 caracteres'), campo('Repita a senha', s2)),
    ramo.el,
    h('label', { class: 'marcar' }, produz, 'Eu mesmo(a) produzo o que vendo (usar matéria-prima e receitas)'),
    erro,
    h('div', { class: 'acoes-entrada' }, h('button', { type: 'button', class: 'btn sec', onclick: () => { Object.assign(dados, { nome: n.value, empresa: emp.value, usuario: u.value }); telaLogin(); } }, '← Voltar'), h('button', { type: 'submit', class: 'btn' }, 'Cadastrar →'))));
  n.focus();
}

// ---- tela 3: onde guardar os dados
async function telaArmazenamento() {
  mostrar('login');
  const d = cadastroEmAndamento;
  let st = await chamar('armazenamento:estado');
  const erro = h('p', { class: 'msg-erro', role: 'alert' });
  const area = h('div', {});
  const btn = h('button', { type: 'button', class: 'btn' }, 'Finalizar cadastro');
  const finalizar = async () => {
    erro.textContent = ''; btn.disabled = true;
    try {
      Estado.usuario = await chamar('auth:primeiro-acesso', { usuario: d.usuario, nome: d.nome, senha: d.senha, ramo: d.ramo, usa_producao: d.produz, empresa: d.empresa });
      cadastroEmAndamento = { nome: '', empresa: '', ramo: 'personalizados', produz: true, usuario: '', senha: '' };
      await carregarConfig();
      iniciarApp();
    } catch (e) { erro.textContent = e.message; btn.disabled = false; }
  };
  btn.addEventListener('click', finalizar);
  const pintar = async () => {
    st = await chamar('armazenamento:estado');
    area.replaceChildren(
      seletorArmazenamento(st.modo, (id, novo) => { if (id === 'mysql' && !novo.conectado) { pintarMysql(novo.erro); } else pintar(); }),
      st.modo === 'local' ? h('p', { class: 'suave' }, 'Os dados ficam em um arquivo no seu computador. Você pode mudar isso depois em Configuração.') : null);
    if (st.modo === 'mysql' && !st.conectado) await pintarMysql(st.erro);
  };
  const pintarMysql = async motivo => {
    const cfg = await chamar('db:config-ler');
    area.replaceChildren(seletorArmazenamento('mysql', (id) => { if (id === 'local') pintar(); }), motivo ? h('div', { class: 'erro-box' }, motivo) : null,
      formularioConexao(cfg, async () => pintar()));
  };
  $('#telaLogin').replaceChildren(h('div', { class: 'cartao-entrada largo' },
    passos(2, 2), marca('Onde você quer guardar os dados?'), area, erro,
    h('div', { class: 'acoes-entrada' }, h('button', { type: 'button', class: 'btn sec', onclick: () => telaCadastro() }, '← Voltar'), btn)));
  await pintar();
}

function escolhaRamo(aoMudar, inicial = 'personalizados') {
  let atual = inicial;
  const wrap = h('div', { class: 'escolhas duas' });
  const pintar = () => wrap.replaceChildren(...Object.entries(RAMOS).map(([id, r]) => h('button', { type: 'button', class: 'escolha' + (id === atual ? ' ativa' : ''),
    onclick: () => { atual = id; pintar(); aoMudar(id); } }, h('b', {}, r.nome), h('span', {}, r.desc))));
  pintar();
  return { el: h('div', {}, h('div', { class: 'rotulo-bloco' }, 'Qual é o ramo do seu negócio?'), wrap), valor: () => atual };
}

// ---------------------------------------------------------------- aplicativo
async function carregarConfig() { Estado.config = await chamar('config:ler'); }

function montarMenu() {
  const menu = $('#menu');
  menu.replaceChildren();
  const lm = logoEmpresa('menu', 46);
  if (lm) menu.append(h('div', { class: 'menu-logo' }, lm));
  MENU.forEach(g => {
    const itens = g.itens.filter(i => (!i[3] || ehAdmin()) && (!i[4] || usaProducao()));
    if (!itens.length) return;
    if (g.grupo) menu.append(h('div', { class: 'grupo' }, g.grupo));
    itens.forEach(([id, rot, ico]) => menu.append(h('button', { type: 'button', 'data-tela': id, class: id === telaAtual ? 'ativo' : '', onclick: () => ir(id) }, icone(ico), rot)));
  });
  menu.append(h('div', { class: 'rodape' }, h('button', { type: 'button', onclick: sair }, icone('sair'), 'Sair')));
}

function iniciarApp() {
  mostrar('app');
  $('#tbUsuario').textContent = `${Estado.usuario.nome} · ${ehAdmin() ? 'Administrador' : 'Operador'}`;
  telaAtual = null;
  limparCache();
  montarMenu();
  atualizarRodape();
  ir('painel');
}

async function atualizarRodape() {
  try {
    const st = await chamar('db:status');
    const el = $('#sbConexao');
    el.classList.toggle('erro', !st.conectado);
    el.textContent = !st.conectado ? 'Sem acesso aos dados' : st.modo === 'local' ? 'Dados guardados neste computador' : `Conectado a ${st.banco} em ${st.servidor}`;
  } catch (_) {}
  if (Estado.info) $('#sbVersao').textContent = `Versão ${Estado.info.versao}`;
}

// As telas ficam guardadas: ao voltar para uma aba, ela continua de onde parou
const cacheTelas = new Map();
function limparCache() { cacheTelas.clear(); }

async function ir(nome, params) {
  const tela = Telas[nome];
  if (!tela) return;
  const token = ++tokenNavegacao;
  telaAtual = nome;
  document.querySelectorAll('#menu button[data-tela]').forEach(b => b.classList.toggle('ativo', b.dataset.tela === nome));
  $('#tbTela').textContent = tela.titulo;
  const raiz = $('#conteudo');
  const guardada = !params && tela.cache !== false ? cacheTelas.get(nome) : null;
  if (guardada) {
    raiz.replaceChildren(guardada);
    animar(guardada);
    try { if (guardada.refrescar) await guardada.refrescar(); } catch (e) { falha(e); }
    return;
  }
  raiz.replaceChildren(carregando());
  try {
    const conteudo = h('div', { class: 'tela' });
    await tela.montar(conteudo, params || {});
    if (token !== tokenNavegacao) return;
    raiz.replaceChildren(conteudo);
    animar(conteudo);
    if (tela.cache !== false) cacheTelas.set(nome, conteudo);
  } catch (e) {
    console.error(e);
    if (token === tokenNavegacao) raiz.replaceChildren(h('div', { class: 'erro-box' }, e.message || String(e)));
    if (/Sess[aã]o expirada/.test(e.message || '')) sair();
  }
}
const recarregar = () => { cacheTelas.delete(telaAtual); return ir(telaAtual); };

async function sair() {
  try { await chamar('auth:sair'); } catch (_) {}
  Estado.usuario = null;
  limparCache();
  try { await aposConexao(); } catch (e) { telaConexao(e.message); }
}

// ---------------------------------------------------------------- início
(async function iniciar() {
  $('#tbLogo').replaceChildren(logoSigma(20));
  iniciarTema();
  iniciarBarraTitulo();
  iniciarAtualizacao();
  try { Estado.info = await window.sigma.info(); document.title = `${Estado.info.nome} - ${Estado.info.versao}`; } catch (_) {}
  try {
    const st = await chamar('db:status');
    if (!st.conectado) return telaConexao(st.erro);
    await aposConexao();
  } catch (e) { telaConexao(e.message); }
})();
