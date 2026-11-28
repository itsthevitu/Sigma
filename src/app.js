/* Inicialização: tema, barra de título, onde guardar os dados, login, menu e navegação */
const MENU = [
  { itens: [['painel', 'Início', 'painel'], ['dashboard', 'Dashboard', 'dashboard']] },
  { grupo: 'Dia a dia', itens: [['vendas', 'Vendas', 'venda'], ['compras', 'Compras', 'entrada'], ['producao', 'Produzir', 'fabrica', false, true]] },
  { grupo: 'Estoque', itens: [['produtos', 'Produtos e estoque', 'caixa'], ['movimentos', 'Histórico do estoque', 'setas']] },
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

// ---------------------------------------------------------------- telas de entrada
function mostrar(qual) {
  $('#telaConexao').hidden = qual !== 'conexao';
  $('#telaLogin').hidden = qual !== 'login';
  $('#app').hidden = qual !== 'app';
  $('#tbUsuario').textContent = '';
  $('#tbTela').textContent = '';
}

const marca = sub => h('div', { class: 'marca' }, h('img', { src: '../assets/logo.png', alt: '' }), h('div', {}, h('h1', {}, 'Sigma'), h('p', { class: 'suave' }, sub)));

// Onde os dados ficam: neste computador (arquivo) ou em um banco de dados MySQL
function seletorArmazenamento(modo) {
  const opcoes = [['local', 'Neste computador', 'Mais simples. Não precisa instalar nada.'], ['mysql', 'Banco de dados', 'MySQL. Para usar em mais de um computador.']];
  return h('div', {}, h('div', { class: 'rotulo-bloco' }, 'Onde guardar os dados?'),
    h('div', { class: 'escolhas duas' }, opcoes.map(([id, t, d]) => h('button', { type: 'button', class: 'escolha' + (id === modo ? ' ativa' : ''), onclick: async () => {
      if (id === modo) return;
      try {
        const st = await chamar('armazenamento:definir', { modo: id });
        if (!st.conectado) return telaConexao(st.erro);
        await aposConexao();
      } catch (e) { falha(e); }
    } }, h('b', {}, t), h('span', {}, d)))));
}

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

async function aposConexao() {
  const sit = await chamar('auth:situacao');
  const st = await chamar('armazenamento:estado');
  telaLogin(sit.semUsuarios, st.modo);
}

function escolhaRamo(aoMudar, inicial = 'personalizados') {
  let atual = inicial;
  const wrap = h('div', { class: 'escolhas duas' });
  const pintar = () => wrap.replaceChildren(...Object.entries(RAMOS).map(([id, r]) => h('button', { type: 'button', class: 'escolha' + (id === atual ? ' ativa' : ''),
    onclick: () => { atual = id; pintar(); aoMudar(id); } }, h('b', {}, r.nome), h('span', {}, r.desc))));
  pintar();
  return { el: h('div', {}, h('div', { class: 'rotulo-bloco' }, 'Qual é o ramo do seu negócio?'), wrap), valor: () => atual };
}

function telaLogin(primeiroAcesso, modo) {
  mostrar('login');
  const erro = h('p', { class: 'msg-erro', role: 'alert' });
  let lembrado = '';
  try { lembrado = localStorage.getItem('sigma_usuario') || ''; } catch (_) {}
  const raiz = $('#telaLogin');

  const entrar = async (canal, dados, btn) => {
    erro.textContent = '';
    btn.disabled = true;
    try {
      Estado.usuario = await chamar(canal, dados);
      if (!primeiroAcesso) { try { localStorage.setItem('sigma_usuario', dados.usuario.toLowerCase()); } catch (_) {} }
      await carregarConfig();
      iniciarApp();
    } catch (e) { erro.textContent = e.message; btn.disabled = false; }
  };

  if (primeiroAcesso) {
    const u = entrada('text', { required: true, maxlength: 60, autocomplete: 'off', placeholder: 'ex.: maria' });
    const n = entrada('text', { required: true, maxlength: 120, placeholder: 'Seu nome' });
    const s = entrada('password', { required: true, minlength: 6 });
    const s2 = entrada('password', { required: true, minlength: 6 });
    const produz = entrada('checkbox'); produz.checked = RAMOS.personalizados.producao;
    const ramo = escolhaRamo(id => { produz.checked = RAMOS[id].producao; });
    const btn = h('button', { type: 'submit', class: 'btn cheio' }, 'Criar acesso e entrar');
    raiz.replaceChildren(h('form', { class: 'cartao-entrada largo', autocomplete: 'off', onsubmit: e => {
      e.preventDefault();
      if (s.value !== s2.value) { erro.textContent = 'As senhas não conferem.'; return; }
      entrar('auth:primeiro-acesso', { usuario: u.value, nome: n.value, senha: s.value, ramo: ramo.valor(), usa_producao: produz.checked }, btn);
    } },
      marca('Vamos criar o seu acesso'),
      seletorArmazenamento(modo),
      h('div', { class: 'linha-campos dois' }, campo('Seu nome', n), campo('Usuário de login', u)),
      h('div', { class: 'linha-campos dois' }, campo('Senha', s, 'Mínimo de 6 caracteres'), campo('Repita a senha', s2)),
      ramo.el,
      h('label', { class: 'marcar' }, produz, 'Eu mesmo(a) produzo o que vendo (usar matéria-prima e receitas)'),
      btn, erro));
    n.focus();
    return;
  }

  const u = entrada('text', { required: true, value: lembrado, autocomplete: 'username' });
  const s = entrada('password', { required: true, autocomplete: 'current-password' });
  const btn = h('button', { type: 'submit', class: 'btn cheio' }, 'Entrar');
  raiz.replaceChildren(h('form', { class: 'cartao-entrada', onsubmit: e => { e.preventDefault(); entrar('auth:login', { usuario: u.value, senha: s.value }, btn); } },
    marca('Entre para continuar'), seletorArmazenamento(modo), campo('Usuário', u), campo('Senha', s), btn, erro));
  (lembrado ? s : u).focus();
}

// ---------------------------------------------------------------- aplicativo
async function carregarConfig() { Estado.config = await chamar('config:ler'); }

function montarMenu() {
  const menu = $('#menu');
  menu.replaceChildren();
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

async function ir(nome, params) {
  const tela = Telas[nome];
  if (!tela) return;
  const token = ++tokenNavegacao;
  telaAtual = nome;
  document.querySelectorAll('#menu button[data-tela]').forEach(b => b.classList.toggle('ativo', b.dataset.tela === nome));
  $('#tbTela').textContent = tela.titulo;
  const raiz = $('#conteudo');
  raiz.replaceChildren(carregando());
  raiz.scrollTop = 0;
  try {
    const conteudo = h('div', {});
    await tela.montar(conteudo, params || {});
    if (token === tokenNavegacao) raiz.replaceChildren(conteudo);
  } catch (e) {
    console.error(e);
    if (token === tokenNavegacao) raiz.replaceChildren(h('div', { class: 'erro-box' }, e.message || String(e)));
    if (/Sess[aã]o expirada/.test(e.message || '')) sair();
  }
}
const recarregar = () => ir(telaAtual);

async function sair() {
  try { await chamar('auth:sair'); } catch (_) {}
  Estado.usuario = null;
  try { await aposConexao(); } catch (e) { telaConexao(e.message); }
}

// ---------------------------------------------------------------- início
(async function iniciar() {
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
