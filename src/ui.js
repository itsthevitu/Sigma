/* Utilitários de interface compartilhados por todas as telas */
// append/prepend/replaceChildren do navegador escrevem "null" na tela quando recebem null: aqui valores vazios são ignorados
['append', 'prepend', 'replaceChildren'].forEach(m => {
  const original = Element.prototype[m];
  Element.prototype[m] = function (...filhos) { return original.apply(this, filhos.flat(Infinity).filter(f => f != null && f !== false && f !== '')); };
});
const Telas = {};          // cada arquivo em telas/ registra: Telas.nome = { titulo, montar(raiz) }
const Estado = { usuario: null, info: null };
const chamar = (canal, dados) => window.sigma.chamar(canal, dados);
const $ = (sel, raiz = document) => raiz.querySelector(sel);

// ---------------------------------------------------------------- criação de elementos
function h(tag, attrs, ...filhos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  const add = f => {
    if (f == null || f === false) return;
    if (Array.isArray(f)) return f.forEach(add);
    el.append(f instanceof Node ? f : document.createTextNode(String(f)));
  };
  filhos.forEach(add);
  return el;
}

const ICONES = {
  painel: '<path d="M2 9.5 8 4l6 5.5M3.5 8.5V14h9V8.5"/>',
  caixa: '<path d="M2 5l6-3 6 3v6l-6 3-6-3zM2 5l6 3 6-3M8 8v6"/>',
  setas: '<path d="M3 5h10M10 2l3 3-3 3M13 11H3M6 8l-3 3 3 3"/>',
  fabrica: '<path d="M2 14V7l4 2V7l4 2V4h4v10zM5 12h1M9 12h1"/>',
  entrada: '<path d="M8 2v9M4.5 7.5 8 11l3.5-3.5M3 14h10"/>',
  venda: '<path d="M2 3h2l1.5 7h7L14 5H5M6.5 13.5h.01M12 13.5h.01"/>',
  pessoas: '<circle cx="6" cy="5.5" r="2.5"/><path d="M1.5 13c.4-2.6 2.2-4 4.5-4s4.1 1.4 4.5 4M11 3.3a2.5 2.5 0 0 1 0 4.4M12 9.3c1.5.4 2.5 1.700 2.800 3.700"/>',
  receber: '<path d="M2 4h12v8H2zM2 7h12M5 10h2"/>',
  pagar: '<path d="M2 4h12v8H2zM5.5 8h5"/>',
  fluxo: '<path d="M2 13V3M2 13h12M4.500 10l3-3 2 2 4-5"/>',
  relatorio: '<path d="M4 2h6l3 3v9H4zM10 2v3h3M6 8h5M6 11h5"/>',
  usuarios: '<circle cx="8" cy="5" r="2.800"/><path d="M2.500 14c.5-3 2.800-4.500 5.500-4.500s5 1.500 5.500 4.500"/>',
  config: '<circle cx="8" cy="8" r="2.200"/><path d="M8 1.500v2M8 12.500v2M1.500 8h2M12.500 8h2M3.400 3.400l1.400 1.400M11.200 11.200l1.400 1.400M12.600 3.400l-1.400 1.400M4.800 11.200l-1.400 1.400"/>',
  balanco: '<path d="M3 2.500h10v11H3zM5.500 6l1.200 1.200L9 4.900M5.500 10.500h5"/>',
  dashboard: '<path d="M2 13V8M6 13V3M10 13V6M14 13V10"/>',
  sair: '<path d="M6 2.500H3v11h3M10 5l3 3-3 3M13 8H6"/>'
};
const icone = nome => h('span', { html: `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">${ICONES[nome] || ''}</svg>` });

// ---------------------------------------------------------------- formatação
const moeda = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const moeda4 = n => Number(n || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2, maximumFractionDigits: 4 });
const qtd = n => Number(n || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 });
const dataBR = s => s ? String(s).slice(0, 10).split('-').reverse().join('/') : '';
const dataHora = s => s ? `${dataBR(s)} ${String(s).slice(11, 16)}` : '';
function hojeISO(deslocDias = 0) {
  const d = new Date(); d.setDate(d.getDate() + deslocDias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const inicioMesISO = () => hojeISO().slice(0, 8) + '01';
const numero = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

const ROTULO_FORMA = { dinheiro: 'Dinheiro', pix: 'Pix', cartao: 'Cartão', boleto: 'Boleto', prazo: 'A prazo', misto: 'Várias formas' };
const FORMAS_AGORA = ['dinheiro', 'pix', 'cartao', 'boleto'];
const ROTULO_ORIGEM = { compra: 'Compra', venda: 'Venda', producao_consumo: 'Consumo na produção', producao_entrada: 'Produção', ajuste: 'Ajuste', perda: 'Perda', uso_interno: 'Uso interno', inventario: 'Inventário', estorno: 'Estorno' };
const ROTULO_TIPO_PROD = { produto_acabado: 'Produto', materia_prima: 'Matéria-prima' };
// Produtos sempre aparecem antes das matérias-primas
const ordenarProdutos = lista => [...lista].sort((a, b) => (a.tipo === b.tipo ? a.nome.localeCompare(b.nome, 'pt-BR') : a.tipo === 'produto_acabado' ? -1 : 1));

// ---------------------------------------------------------------- ramos de negócio
// Cada ramo define campos extras do produto (e da venda) e se o negócio produz o que vende.
const RAMOS = {
  personalizados: {
    nome: 'Personalizados e encomendas', desc: 'Canecas, copos, lembrancinhas, topos de bolo… feitos sob pedido.', producao: true,
    unidades: ['un', 'cx', 'pç', 'kit', 'm', 'kg'],
    produto: [{ k: 'tema', t: 'Tema / modelo', dica: 'Ex.: Flork, Unicórnio' }, { k: 'tamanho', t: 'Tamanho / medida', dica: 'Ex.: 350 ml, 20 cm' }, { k: 'cor', t: 'Cor' }, { k: 'prazo', t: 'Prazo de produção (dias)', tipo: 'number' }],
    venda: [],
  },
  roupas: {
    nome: 'Loja de roupas', desc: 'Roupas, calçados e acessórios.', producao: false, unidades: ['un', 'pç', 'par'],
    produto: [{ k: 'marca', t: 'Marca' }, { k: 'tamanho', t: 'Tamanho', tipo: 'select', opcoes: ['PP', 'P', 'M', 'G', 'GG', 'XG', 'Único', '34', '36', '38', '40', '42', '44', '46'] }, { k: 'cor', t: 'Cor' },
      { k: 'genero', t: 'Público', tipo: 'select', opcoes: ['Feminino', 'Masculino', 'Infantil', 'Unissex'] }, { k: 'colecao', t: 'Coleção / temporada' }],
    venda: [], dicaProduto: 'Cadastre cada tamanho e cor como um produto (ex.: Camiseta básica M azul).'
  },
  perfumaria: {
    nome: 'Perfumaria e cosméticos', desc: 'Perfumes, cremes, maquiagem e afins.', producao: false, unidades: ['un', 'mL', 'cx'],
    produto: [{ k: 'marca', t: 'Marca' }, { k: 'volume', t: 'Volume (mL)', tipo: 'number' },
      { k: 'familia', t: 'Família olfativa', tipo: 'select', opcoes: ['Cítrica', 'Floral', 'Amadeirada', 'Oriental', 'Doce', 'Fresca', 'Aromática'] },
      { k: 'concentracao', t: 'Concentração', tipo: 'select', opcoes: ['Body splash', 'Eau de Cologne', 'Eau de Toilette', 'Eau de Parfum', 'Parfum'] },
      { k: 'genero', t: 'Público', tipo: 'select', opcoes: ['Feminino', 'Masculino', 'Unissex'] }, { k: 'validade', t: 'Validade', tipo: 'date' }],
    venda: []
  },
  mercado: {
    nome: 'Mercado / mercearia', desc: 'Alimentos, bebidas e produtos do dia a dia.', producao: false, unidades: ['un', 'kg', 'g', 'L', 'mL', 'cx', 'pct', 'dz'],
    produto: [{ k: 'codigo_barras', t: 'Código de barras', mascara: 'digitos', dica: 'Na venda, digite ou leia o código para achar o produto' }, { k: 'marca', t: 'Marca' },
      { k: 'categoria', t: 'Seção', tipo: 'select', opcoes: ['Mercearia', 'Bebidas', 'Hortifruti', 'Açougue', 'Frios e laticínios', 'Padaria', 'Limpeza', 'Higiene', 'Outros'] }, { k: 'validade', t: 'Validade', tipo: 'date' }],
    venda: []
  },
  outro: {
    nome: 'Outro ramo', desc: 'Qualquer outro tipo de negócio.', producao: true, unidades: ['un', 'kg', 'g', 'L', 'mL', 'm', 'cx', 'pç', 'pct'],
    produto: [{ k: 'marca', t: 'Marca' }, { k: 'categoria', t: 'Categoria' }], venda: []
  }
};
const ramoAtual = () => RAMOS[Estado.config && Estado.config.ramo] || RAMOS.outro;
const usaProducao = () => (Estado.config ? Estado.config.usa_producao === '1' : true);
// Acha um produto pelo texto digitado. Ao confirmar (Enter): código exato, número igual ao código (1 acha 01),
// código de barras ou parte única do nome. Enquanto digita, só vale o item escolhido na lista.
function buscarProduto(produtos, texto, confirmar = false) {
  const t = String(texto || '').trim().toLowerCase();
  if (!t) return null;
  const porRotulo = produtos.find(p => rotuloProduto(p).toLowerCase() === t);
  if (porRotulo || !confirmar) return porRotulo || null;
  const soNumero = /^\d+$/.test(t);
  return produtos.find(p => String(p.codigo).toLowerCase() === t)
    || (soNumero ? produtos.find(p => /^\d+$/.test(String(p.codigo)) && Number(p.codigo) === Number(t)) : null)
    || produtos.find(p => String(extrasDe(p).codigo_barras || '').toLowerCase() === t)
    || (() => { const r = produtos.filter(p => p.nome.toLowerCase().includes(t)); return r.length === 1 ? r[0] : null; })();
}
const extrasDe = p => { try { return JSON.parse(p.extras || '{}') || {}; } catch (_) { return {}; } };
const detalhesProduto = (p, max = 3) => Object.values(extrasDe(p)).filter(Boolean).slice(0, max).map(v => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? dataBR(v) : v)).join(' / ');

// Campos específicos do ramo (produto ou venda). valores() devolve { chave: texto }.
function camposDoRamo(defs, atuais = {}) {
  const refs = defs.map(c => {
    let el;
    if (c.tipo === 'select') el = seletor([['', '—'], ...c.opcoes.map(o => [o, o])], atuais[c.k] || '');
    else if (c.tipo === 'textarea') el = h('textarea', { maxlength: 300 }, atuais[c.k] || '');
    else { el = entrada(c.tipo || 'text', { value: atuais[c.k] || '', maxlength: 100, ...(c.tipo === 'number' ? { step: 'any', min: '0' } : {}) }); if (c.mascara) mascara(el, c.mascara); }
    return { c, el };
  });
  const nodes = refs.map(({ c, el }) => { const n = campo(c.t, el, c.dica); if (c.tipo === 'textarea') n.classList.add('span-todos'); return n; });
  return { el: h('div', { class: 'linha-campos' }, nodes), valores: () => Object.fromEntries(refs.map(({ c, el }) => [c.k, el.value])) };
}

function formatar(f, v) {
  if (v == null || v === '') return '';
  switch (f) {
    case 'moeda': return moeda(v);
    case 'moeda4': return moeda4(v);
    case 'qtd': return qtd(v);
    case 'dt': return dataHora(v);
    case 'data': return dataBR(v);
    default: return String(v);
  }
}

// animação curta ao trocar de tela
function animar(el) {
  el.classList.remove('anima');
  void el.offsetWidth;
  el.classList.add('anima');
}

// ---------------------------------------------------------------- avisos
function toast(msg, tipo = '') {
  const el = h('div', { class: 'toast ' + tipo, role: 'status' }, msg);
  $('#toasts').append(el);
  setTimeout(() => el.remove(), tipo === 'erro' ? 6500 : 3200);
}
const falha = e => { console.error(e); toast(e && e.message ? e.message : String(e), 'erro'); };

// Executa uma ação assíncrona; mostra o erro em aviso e desabilita o botão enquanto roda
async function rodar(botao, fn) {
  if (botao) botao.disabled = true;
  try { return await fn(); } catch (e) { falha(e); } finally { if (botao) botao.disabled = false; }
}

// ---------------------------------------------------------------- modal
function modal({ titulo, subtitulo, corpo, largo, estreito, salvar = 'Salvar', cancelar = 'Cancelar', aoSalvar, perigo, extra }) {
  return new Promise(resolve => {
    let resultado = false;
    const dlg = h('dialog', { class: 'modal' + (largo ? ' largo' : '') + (estreito ? ' estreito' : '') });
    const erro = h('div', { class: 'erro-box', role: 'alert', hidden: true });
    const fechar = v => { resultado = v; dlg.close(); };
    const btnOk = h('button', { type: 'submit', class: 'btn' + (perigo ? ' perigo' : '') }, salvar);
    const form = h('form', {
      novalidate: false,
      onsubmit: async e => {
        e.preventDefault();
        if (!aoSalvar) return fechar(true);
        btnOk.disabled = true; erro.hidden = true;
        try {
          const r = await aoSalvar();
          if (r !== false) fechar(r === undefined ? true : r);
        } catch (err) { erro.textContent = err.message || String(err); erro.hidden = false; erro.scrollIntoView({ block: 'nearest' }); }
        finally { btnOk.disabled = false; }
      }
    },
      h('div', { class: 'modal-cab' }, h('h2', {}, titulo), subtitulo ? h('p', {}, subtitulo) : null),
      h('div', { class: 'modal-corpo' }, corpo, erro),
      h('div', { class: 'modal-rod' },
        extra ? h('span', { class: 'esq' }, extra) : null,
        cancelar ? h('button', { type: 'button', class: 'btn sec', onclick: () => fechar(false) }, cancelar) : null,
        salvar ? btnOk : null));
    dlg.append(form);
    dlg.addEventListener('close', () => { dlg.remove(); resolve(resultado); });
    document.body.append(dlg);
    dlg.showModal();
    const primeiro = form.querySelector('input:not([type=hidden]):not([disabled]), select, textarea');
    if (primeiro) primeiro.focus();
  });
}

const confirmar = (mensagem, { titulo = 'Confirmar', ok = 'Confirmar', perigo = false, detalhe } = {}) =>
  modal({ titulo, corpo: h('div', {}, h('p', {}, mensagem), detalhe ? h('p', { class: 'suave' }, detalhe) : null), salvar: ok, perigo });

// ---------------------------------------------------------------- componentes
function campo(rotulo, input, dica) {
  return h('label', { class: 'campo' }, h('span', { class: 'rot' }, rotulo), input, dica ? h('small', {}, dica) : null);
}
const entrada = (tipo, props = {}) => h('input', { type: tipo, ...props });
function seletor(opcoes, valor, props = {}) {
  const s = h('select', props, opcoes.map(([v, t]) => h('option', { value: v }, t)));
  if (valor != null) s.value = valor;
  return s;
}
const chip = (texto, tipo = '') => h('span', { class: 'chip ' + tipo }, texto);

function cabecalho(titulo, sub, ...acoes) {
  return h('div', { class: 'cab' },
    h('div', {}, h('h1', {}, titulo), sub ? h('p', { class: 'sub' }, sub) : null),
    h('div', { class: 'acoes' }, acoes));
}

function vazio(titulo, texto) { return h('div', { class: 'vazio' }, h('strong', {}, titulo), texto || ''); }

// colunas: { t: título, k: chave, f: (linha) => conteúdo, dir: alinhar à direita, cls }
function tabela({ colunas, linhas, vazioTitulo = 'Nada por aqui', vazioTexto = '', aoClicar, classeLinha, rodape }) {
  if (!linhas.length) return h('div', { class: 'tabela-wrap' }, vazio(vazioTitulo, vazioTexto));
  const tb = h('tbody', {}, linhas.map(r => h('tr', { class: [aoClicar ? 'clicavel' : '', classeLinha ? classeLinha(r) : ''].join(' ').trim(), onclick: aoClicar ? () => aoClicar(r) : null },
    colunas.map(c => h('td', { class: [c.dir ? 'dir' : '', c.cls || ''].join(' ').trim() }, c.f ? c.f(r) : (c.fmt ? formatar(c.fmt, r[c.k]) : r[c.k]))))));
  const tf = rodape ? h('tfoot', {}, h('tr', {}, colunas.map((c, i) => h('td', { class: c.dir ? 'dir' : '' }, rodape[i] ?? '')))) : null;
  return h('div', { class: 'tabela-wrap' }, h('table', {},
    h('thead', {}, h('tr', {}, colunas.map(c => h('th', { class: c.dir ? 'dir' : '' }, c.t)))), tb, tf));
}

// Mostra um indicador simples enquanto carrega
const carregando = () => h('div', { class: 'vazio' }, 'Carregando…');

// ---------------------------------------------------------------- editor de itens (compra, venda, ficha técnica)
let _uid = 0;
const rotuloProduto = p => { const d = detalhesProduto(p, 2); return `${p.codigo} · ${p.nome}${d ? ` (${d})` : ''}`; };

// modo: 'venda' (preço de venda) | 'compra' (custo) | 'receita' (só quantidade)
function editorItens({ produtos, modo, itens = [], aoMudar = () => {} }) {
  const mapa = new Map(produtos.map(p => [rotuloProduto(p), p]));
  const dl = h('datalist', { id: 'dl' + (++_uid) }, produtos.map(p => h('option', { value: rotuloProduto(p) })));
  const linhas = [];
  const tbody = h('tbody');
  const mostraValor = modo !== 'receita';

  const acharProduto = (texto, parcial) => (parcial ? buscarProduto(produtos, texto, true) : mapa.get(texto) || null);

  function recalcular() {
    linhas.forEach(l => {
      const sub = numero(l.qtd.value) * numero(l.val ? l.val.value : 0);
      l.sub.textContent = mostraValor ? moeda(sub) : '';
      if (modo === 'venda' && l.produto) {
        const falta = numero(l.qtd.value) > Number(l.produto.estoque);
        l.est.textContent = `${qtd(l.produto.estoque)} ${l.produto.unidade}`;
        l.est.className = 'suave nowrap' + (falta ? ' neg' : '');
      }
    });
    aoMudar();
  }

  function adicionar(ini = {}) {
    const l = { produto: null };
    l.prod = entrada('text', { list: dl.id, placeholder: modo === 'receita' ? 'Escolha a matéria-prima' : 'Nome, código ou código de barras', autocomplete: 'off' });
    l.qtd = entrada('number', { step: 'any', min: '0', placeholder: '0', value: ini.quantidade ?? '' });
    l.un = h('span', { class: 'suave' });
    l.est = h('span', { class: 'suave nowrap' });
    l.sub = h('span', {});
    if (mostraValor) l.val = entrada('number', { step: 'any', min: '0', placeholder: '0,00', value: ini.valor ?? '' });
    const escolher = (parcial) => {
      const p = acharProduto(l.prod.value, parcial === true);
      if (p && l.prod.value !== rotuloProduto(p)) l.prod.value = rotuloProduto(p);
      l.produto = p || null;
      l.un.textContent = p ? p.unidade : '';
      if (p && mostraValor && !numero(l.val.value)) l.val.value = modo === 'venda' ? p.preco_venda : (Number(p.custo_medio) || '');
      if (p && linhas[linhas.length - 1] === l) adicionar(); // sempre sobra uma linha em branco
      recalcular();
    };
    l.prod.addEventListener('input', () => escolher(false));
    l.prod.addEventListener('change', () => escolher(true));
    [l.qtd, l.val].forEach(i => i && i.addEventListener('input', recalcular));
    // Enter passa para o próximo campo (e não envia o formulário por engano)
    const proximo = { prod: () => l.qtd, qtd: () => l.val || null, val: null };
    [['prod', l.prod], ['qtd', l.qtd], ['val', l.val]].forEach(([nome, el]) => el && el.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (nome === 'prod') escolher(true);
      const alvo = proximo[nome] && proximo[nome]();
      if (alvo) return alvo.focus();
      const i = linhas.indexOf(l);
      (linhas[i + 1] || adicionar()).prod.focus();
    }));
    const tr = h('tr', {},
      h('td', {}, l.prod),
      h('td', { class: 'col-qtd' }, l.qtd),
      h('td', { style: 'width:44px' }, l.un),
      modo === 'venda' ? h('td', {}, l.est) : null,
      mostraValor ? h('td', { class: 'col-val' }, l.val) : null,
      mostraValor ? h('td', { class: 'col-sub' }, l.sub) : null,
      h('td', { class: 'col-x' }, h('button', { type: 'button', class: 'btn sec mini', title: 'Remover item', 'aria-label': 'Remover item', onclick: () => { linhas.splice(linhas.indexOf(l), 1); tr.remove(); recalcular(); } }, '✕')));
    l.tr = tr; linhas.push(l); tbody.append(tr);
    if (ini.produto_id) {
      const p = produtos.find(x => x.id === ini.produto_id);
      if (p) { l.prod.value = rotuloProduto(p); l.produto = p; l.un.textContent = p.unidade; }
    }
    recalcular();
    return l;
  }

  const rotValor = modo === 'venda' ? 'Preço unit.' : 'Custo unit.';
  const el = h('div', {}, dl,
    h('table', { class: 'itens-tabela' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Produto'), h('th', {}, 'Quantidade'), h('th', {}, ''), modo === 'venda' ? h('th', {}, 'Em estoque') : null,
        mostraValor ? h('th', {}, rotValor) : null, mostraValor ? h('th', { class: 'dir' }, 'Subtotal') : null, h('th', {}, ''))),
      tbody),
    h('button', { type: 'button', class: 'btn sec mini', style: 'margin-top:6px', onclick: () => adicionar().prod.focus() }, '+ Adicionar item'));

  itens.forEach(adicionar);
  if (!itens.length) adicionar();

  return {
    el,
    total: () => linhas.reduce((s, l) => s + numero(l.qtd.value) * numero(l.val ? l.val.value : 0), 0),
    // devolve os itens preenchidos; lança erro se alguma linha tiver texto sem produto válido
    obter() {
      const out = [];
      for (const l of linhas) {
        if (!l.prod.value.trim() && !numero(l.qtd.value)) continue;
        if (!l.produto) throw new Error(`Produto não encontrado: "${l.prod.value}". Escolha um item da lista.`);
        out.push({ produto_id: l.produto.id, insumo_id: l.produto.id, quantidade: numero(l.qtd.value),
          preco_unit: modo === 'venda' ? numero(l.val.value) : undefined, custo_unit: modo === 'compra' ? numero(l.val.value) : undefined });
      }
      return out;
    }
  };
}

// ---------------------------------------------------------------- exportação (CSV e PDF)
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function csvDe(colunas, linhas) {
  const cel = (c, r) => {
    const v = r[c.k];
    if (v == null) return '';
    if (['moeda', 'moeda4', 'qtd'].includes(c.f)) return String(Number(v)).replace('.', ',');
    return c.f ? formatar(c.f, v) : String(v);
  };
  const protege = s => /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  return [colunas.map(c => protege(c.t)).join(';'), ...linhas.map(r => colunas.map(c => protege(cel(c, r))).join(';'))].join('\r\n');
}

function htmlRelatorio({ titulo, periodo, colunas, linhas, totais }) {
  const dir = c => ['moeda', 'moeda4', 'qtd'].includes(c.f) ? ' class="d"' : '';
  const corpo = linhas.map(r => `<tr>${colunas.map(c => `<td${dir(c)}>${esc(formatar(c.f, r[c.k]))}</td>`).join('')}</tr>`).join('');
  const rod = totais ? `<tr class="t">${colunas.map((c, i) => `<td${dir(c)}>${esc(totais[i] ?? '')}</td>`).join('')}</tr>` : '';
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)}</title><style>
    body{font:11px "Segoe UI",Arial,sans-serif;color:#172221;margin:0}h1{font-size:18px;margin:0 0 2px}p{margin:0 0 14px;color:#555}
    table{width:100%;border-collapse:collapse}th{background:#eef2f1;text-align:left;padding:5px 6px;border-bottom:1.5px solid #0b3b3b;font-size:10.5px}
    td{padding:4px 6px;border-bottom:1px solid #dde3e1}.d{text-align:right}.t td{font-weight:700;border-top:1.5px solid #0b3b3b;background:#f5f8f7}
    </style></head><body ${colunas.length > 6 ? 'data-paisagem' : ''}><h1>${esc(titulo)}</h1><p>${esc(periodo || '')} · emitido em ${dataHora(new Date().toISOString().replace('T', ' '))}</p>
    <table><thead><tr>${colunas.map(c => `<th${dir(c)}>${esc(c.t)}</th>`).join('')}</tr></thead><tbody>${corpo}${rod}</tbody></table></body></html>`;
}

async function exportar(tipo, rel) {
  const base = rel.titulo.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_');
  const caminho = tipo === 'csv'
    ? await window.sigma.exportarCSV(`${base}.csv`, csvDe(rel.colunas, rel.linhas))
    : await window.sigma.exportarPDF(`${base}.pdf`, htmlRelatorio(rel));
  if (caminho) { toast('Arquivo salvo.', 'ok'); window.sigma.mostrarArquivo(caminho); }
}

// ---------------------------------------------------------------- cores do sistema
const CORES_PADRAO = { destaque: '#0f6f6a', menu: '#0b3b3b' };
const CORES_PRONTAS = [
  ['Petróleo', '#0f6f6a', '#0b3b3b'], ['Azul', '#2563eb', '#12284f'], ['Roxo', '#7c3aed', '#2a1550'], ['Rosa', '#db2777', '#4a1230'],
  ['Vinho', '#be123c', '#3f0f1b'], ['Laranja', '#d9680a', '#3d2210'], ['Verde', '#2f855a', '#10331f'], ['Grafite', '#475569', '#1e2733']
];
function hexParaHsl(hex) {
  const n = parseInt(hex.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let hh = 0, s = 0;
  if (d) {
    s = d / (1 - Math.abs(2 * l - 1));
    hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    hh = (hh * 60 + 360) % 360;
  }
  return [hh, s * 100, l * 100];
}
const hsl = (h, s, l) => `hsl(${Math.round(h)} ${Math.round(Math.max(0, Math.min(100, s)))}% ${Math.round(Math.max(0, Math.min(100, l)))}%)`;

function lerCores() {
  try { return JSON.parse(localStorage.getItem('sigma_cores')) || null; } catch (_) { return null; }
}
function salvarCores(c) {
  try { c ? localStorage.setItem('sigma_cores', JSON.stringify(c)) : localStorage.removeItem('sigma_cores'); } catch (_) {}
  aplicarCores();
}
// Aplica as cores escolhidas por cima do tema (claro/escuro)
function aplicarCores() {
  aplicarCoresLogo();
  const st = document.documentElement.style, c = lerCores();
  const vars = ['--prim', '--prim-h', '--prim-texto', '--chrome', '--chrome-2', '--chrome-texto', '--chrome-suave'];
  vars.forEach(v => st.removeProperty(v));
  if (!c) return;
  const escuro = document.documentElement.dataset.tema === 'escuro';
  const [dh, ds, dl] = hexParaHsl(c.destaque);
  const pl = escuro ? Math.max(dl, 58) : Math.min(dl, 48);
  st.setProperty('--prim', hsl(dh, ds, pl));
  st.setProperty('--prim-h', hsl(dh, ds, escuro ? pl + 8 : pl - 8));
  st.setProperty('--prim-texto', pl > 52 ? '#08201e' : '#ffffff');
  const [mh, ms, ml] = hexParaHsl(c.menu);
  const cl = escuro ? Math.min(ml * 0.6, 14) : Math.min(ml, 30); // o menu fica sempre escuro, para o texto branco ler bem
  st.setProperty('--chrome', hsl(mh, Math.min(ms, 60), cl));
  st.setProperty('--chrome-2', hsl(mh, Math.min(ms, 55), cl + 8));
  st.setProperty('--chrome-texto', hsl(mh, Math.min(ms, 25), 90));
  st.setProperty('--chrome-suave', hsl(mh, Math.min(ms, 25), 68));
}


// ---------------------------------------------------------------- lista de todos os produtos (atalho Alt)
function escolherProduto(produtos, titulo = 'Todos os produtos') {
  return new Promise(resolve => {
    let escolhido = null;
    const busca = entrada('search', { placeholder: 'Buscar por nome, código ou código de barras' });
    const area = h('div', {});
    const fechar = () => [...document.querySelectorAll('dialog.modal')].pop()?.close();
    const pintar = () => {
      const t = busca.value.trim().toLowerCase();
      const linhas = produtos.filter(p => !t || `${p.nome} ${p.codigo} ${p.extras || ''}`.toLowerCase().includes(t));
      area.replaceChildren(tabela({ linhas, vazioTitulo: 'Nenhum produto encontrado', aoClicar: p => { escolhido = p; fechar(); }, colunas: [
        { t: 'Código', k: 'codigo', cls: 'nowrap' },
        { t: 'Produto', f: p => h('div', {}, h('b', {}, p.nome), detalhesProduto(p, 4) ? h('div', { class: 'suave' }, detalhesProduto(p, 4)) : null) },
        { t: 'Tipo', f: p => chip(ROTULO_TIPO_PROD[p.tipo], p.tipo === 'materia_prima' ? '' : 'ok') },
        { t: 'Estoque', dir: true, f: p => h('span', { class: Number(p.estoque) <= 0 ? 'neg' : '' }, `${qtd(p.estoque)} ${p.unidade}`) },
        { t: 'Preço', dir: true, f: p => Number(p.preco_venda) ? moeda(p.preco_venda) : '—' }] }));
    };
    busca.addEventListener('input', pintar);
    pintar();
    modal({ titulo, subtitulo: 'Clique em um produto para escolher.', largo: true, salvar: null, cancelar: 'Fechar', corpo: h('div', { class: 'modal-corpo', style: 'padding:0' }, busca, area) }).then(() => resolve(escolhido));
  });
}


// ---------------------------------------------------------------- máscaras de campos
const soDigitos = v => String(v || '').replace(/\D/g, '');
const MASCARAS = {
  doc: v => { // CPF (11 dígitos) ou CNPJ (14)
    const d = soDigitos(v).slice(0, 14);
    if (d.length <= 11) return d.slice(0, 3) + (d.length > 3 ? '.' + d.slice(3, 6) : '') + (d.length > 6 ? '.' + d.slice(6, 9) : '') + (d.length > 9 ? '-' + d.slice(9, 11) : '');
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}${d.length > 12 ? '-' + d.slice(12, 14) : ''}`;
  },
  tel: v => { // (00) 0000-0000 ou (00) 00000-0000
    const d = soDigitos(v).slice(0, 11);
    if (!d) return '';
    if (d.length <= 2) return `(${d}`;
    if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
    if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
    return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
  },
  cep: v => { const d = soDigitos(v).slice(0, 8); return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; },
  uf: v => String(v || '').replace(/[^a-zA-Z]/g, '').slice(0, 2).toUpperCase(),
  digitos: v => soDigitos(v)
};
const DICAS_MASCARA = { doc: '000.000.000-00 ou 00.000.000/0000-00', tel: '(00) 00000-0000', cep: '00000-000', uf: 'UF' };
// aplica a máscara enquanto a pessoa digita (e no valor que já veio preenchido)
function mascara(input, tipo) {
  const f = MASCARAS[tipo];
  if (!f) return input;
  input.value = f(input.value);
  input.addEventListener('input', () => { const antes = input.value; const depois = f(antes); if (antes !== depois) input.value = depois; });
  if (DICAS_MASCARA[tipo] && !input.placeholder) input.placeholder = DICAS_MASCARA[tipo];
  input.setAttribute('inputmode', tipo === 'uf' ? 'text' : 'numeric');
  return input;
}


// ---------------------------------------------------------------- logo do Sigma (desenhada em SVG: dá para mudar as cores)
const SVG_SIGMA = '<svg viewBox="0 0 1024 1024" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect x="24" y="24" width="976" height="976" rx="230"/><path d="M742 372 Q742 265 700 265 L325 265 L545 512 L325 759 L700 759 Q742 759 742 652" fill="none" stroke-width="74" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const logoSigma = (px = 32) => h('span', { class: 'logo-sigma', style: `width:${px}px;height:${px}px`, html: SVG_SIGMA });

// cores do logo: fundo vazio = acompanha a cor do menu
const CORES_LOGO_PADRAO = { fundo: '', simbolo: '#ffffff' };
const CORES_LOGO_PRONTAS = [['Padrão', '', '#ffffff'], ['Dourado', '', '#f5c542'], ['Rosa', '#db2777', '#ffffff'], ['Azul', '#2563eb', '#ffffff'], ['Branco', '#ffffff', '#0f6f6a'], ['Preto', '#111827', '#ffffff']];
function lerCoresLogo() { try { return JSON.parse(localStorage.getItem('sigma_logo')) || null; } catch (_) { return null; } }
function salvarCoresLogo(c) {
  try { c ? localStorage.setItem('sigma_logo', JSON.stringify(c)) : localStorage.removeItem('sigma_logo'); } catch (_) {}
  aplicarCoresLogo();
}
function aplicarCoresLogo() {
  const st = document.documentElement.style, c = lerCoresLogo();
  st.removeProperty('--logo-fundo'); st.removeProperty('--logo-simbolo');
  if (!c) return;
  if (c.fundo) st.setProperty('--logo-fundo', c.fundo);
  if (c.simbolo) st.setProperty('--logo-simbolo', c.simbolo);
}

// ---------------------------------------------------------------- logo da empresa
function logoEmpresaSrc(local) {
  const c = Estado.config || Estado.publica || {};
  return c.empresa_logo && String(c.logo_locais || '').split(',').includes(local) ? c.empresa_logo : null;
}
function logoEmpresa(local, altura = 40) {
  const src = logoEmpresaSrc(local);
  return src ? h('img', { class: 'logo-empresa', src, alt: 'Logo da empresa', style: `max-height:${altura}px` }) : null;
}
// lê a imagem escolhida e reduz para caber no sistema (guardada junto com os dados)
function imagemParaLogo(arquivo, maxW = 420, maxH = 220) {
  return new Promise((resolve, reject) => {
    if (!/^image\//.test(arquivo.type)) return reject(new Error('Escolha um arquivo de imagem (PNG ou JPG).'));
    const leitor = new FileReader();
    leitor.onerror = () => reject(new Error('Não foi possível ler a imagem.'));
    leitor.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Imagem inválida.'));
      img.onload = () => {
        const k = Math.min(1, maxW / img.width, maxH / img.height), w = Math.max(1, Math.round(img.width * k)), hh = Math.max(1, Math.round(img.height * k));
        const c = document.createElement('canvas'); c.width = w; c.height = hh;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0, w, hh);
        let url = c.toDataURL('image/png');
        if (url.length > 400000) { g.fillStyle = '#fff'; g.fillRect(0, 0, w, hh); g.drawImage(img, 0, 0, w, hh); url = c.toDataURL('image/jpeg', 0.85); }
        url.length > 550000 ? reject(new Error('Imagem muito grande. Use uma imagem menor.')) : resolve(url);
      };
      img.src = leitor.result;
    };
    leitor.readAsDataURL(arquivo);
  });
}

// valor curto para rótulos de gráfico: R$ 850 · R$ 12,8 mil · R$ 1,2 mi
function moedaCurta(n) {
  const v = Number(n || 0), a = Math.abs(v);
  const f = (x, suf) => `R$ ${x.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}${suf}`;
  if (a >= 1e6) return f(v / 1e6, ' mi');
  if (a >= 1e4) return f(v / 1e3, ' mil');
  if (a >= 1e3) return `R$ ${Math.round(v).toLocaleString('pt-BR')}`;
  return `R$ ${v.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}`;
}
