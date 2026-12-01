// Balanço de estoque: começa vazio. Informe produto por produto a quantidade que tem hoje e o custo, e salve no final.
Telas.balanco = {
  titulo: 'Balanço',
  async montar(raiz) {
    let produtos = ordenarProdutos(await chamar('produtos:listar', { apenasAtivos: true }));
    const itens = []; // { produto, qtd, custo }
    let atual = null;
    const dl = h('datalist', { id: 'dlbal' + (++_uid) });

    const inpProd = entrada('text', { list: dl.id, placeholder: 'Nome, código ou código de barras', autocomplete: 'off' });
    const inpQtd = entrada('number', { step: 'any', min: '0', placeholder: 'Quantidade em estoque' });
    const inpCusto = entrada('number', { step: 'any', min: '0', placeholder: 'Custo unitário' });
    const info = h('small', { class: 'suave' });
    const lista = h('div', { class: 'lista-flex' });
    const resumo = h('div', { class: 'suave' });
    const btnSalvar = h('button', { type: 'button', class: 'btn', disabled: true }, 'Salvar balanço');

    const pintarOpcoes = () => dl.replaceChildren(...produtos.map(p => h('option', { value: rotuloProduto(p) })));

    function escolher(p) {
      atual = p;
      if (!p) { info.textContent = ''; return; }
      inpProd.value = rotuloProduto(p);
      inpCusto.value = Number(p.custo_medio) || '';
      const jaTem = itens.find(i => i.produto.id === p.id);
      inpQtd.value = jaTem ? jaTem.qtd : '';
      info.textContent = `No sistema: ${qtd(p.estoque)} ${p.unidade} · custo atual ${moeda4(p.custo_medio)}`;
    }

    function adicionar() {
      const p = atual || buscarProduto(produtos, inpProd.value, true);
      if (!p) return toast('Escolha um produto da lista (ou digite o código).', 'erro');
      if (inpQtd.value === '') { inpQtd.focus(); return toast('Informe a quantidade que você tem em estoque agora (pode ser 0).', 'erro'); }
      if (inpCusto.value === '') { inpCusto.focus(); return toast('Informe o custo unitário.', 'erro'); }
      const q = numero(inpQtd.value), c = numero(inpCusto.value);
      if (q < 0 || c < 0) return toast('Quantidade e custo não podem ser negativos.', 'erro');
      const existente = itens.find(i => i.produto.id === p.id);
      if (existente) { existente.qtd = q; existente.custo = c; } else itens.push({ produto: p, qtd: q, custo: c });
      atual = null; inpProd.value = ''; inpQtd.value = ''; inpCusto.value = ''; info.textContent = '';
      pintarLista(); inpProd.focus();
    }

    function pintarLista() {
      const total = itens.reduce((s, i) => s + i.qtd * i.custo, 0);
      resumo.textContent = itens.length ? `${itens.length} ${itens.length === 1 ? 'produto' : 'produtos'} no balanço · valor em estoque ${moeda(total)}` : 'Nenhum produto no balanço ainda.';
      btnSalvar.disabled = !itens.length;
      lista.replaceChildren(tabela({
        linhas: itens, vazioTitulo: 'Balanço zerado', vazioTexto: 'Escolha um produto acima, informe a quantidade e o custo e clique em Adicionar. Repita para cada produto.',
        colunas: [
          { t: 'Código', f: i => i.produto.codigo, cls: 'nowrap' },
          { t: 'Produto', f: i => h('div', {}, h('b', {}, i.produto.nome), detalhesProduto(i.produto, 3) ? h('div', { class: 'suave' }, detalhesProduto(i.produto, 3)) : null) },
          { t: 'No sistema', dir: true, f: i => `${qtd(i.produto.estoque)} ${i.produto.unidade}` },
          { t: 'Quantidade contada', dir: true, f: i => `${qtd(i.qtd)} ${i.produto.unidade}` },
          { t: 'Diferença', dir: true, f: i => { const d = i.qtd - Number(i.produto.estoque); return h('span', { class: d === 0 ? 'suave' : d > 0 ? 'pos' : 'neg' }, d === 0 ? '—' : `${d > 0 ? '+' : ''}${qtd(d)}`); } },
          { t: 'Custo unit.', dir: true, f: i => moeda4(i.custo) },
          { t: 'Valor', dir: true, f: i => moeda(i.qtd * i.custo) },
          { t: '', cls: 'acoes', f: i => h('span', {},
            h('button', { type: 'button', class: 'btn sec mini', onclick: () => { escolher(i.produto); inpQtd.value = i.qtd; inpCusto.value = i.custo; inpQtd.focus(); } }, 'Editar'),
            h('button', { type: 'button', class: 'btn sec mini', title: 'Remover do balanço', onclick: () => { itens.splice(itens.indexOf(i), 1); pintarLista(); } }, '✕')) }
        ]
      }));
    }

    async function salvar() {
      const ok = await confirmar(`Salvar o balanço de ${itens.length} ${itens.length === 1 ? 'produto' : 'produtos'}?`, { titulo: 'Salvar balanço', ok: 'Salvar balanço',
        detalhe: 'O estoque e o custo de cada produto da lista serão ajustados, e cada diferença fica registrada no histórico do estoque. Produtos que não estão na lista não mudam.' });
      if (!ok) return;
      await rodar(btnSalvar, async () => {
        const r = await chamar('produtos:balanco', { itens: itens.map(i => ({ produto_id: i.produto.id, quantidade: i.qtd, custo: i.custo })) });
        toast(`Balanço salvo (${r.alterados} ${r.alterados === 1 ? 'ajuste' : 'ajustes'}).`, 'ok');
        itens.length = 0; pintarLista();
        produtos = ordenarProdutos(await chamar('produtos:listar', { apenasAtivos: true })); pintarOpcoes();
      });
    }
    btnSalvar.addEventListener('click', salvar);

    async function novoBalanco() {
      if (itens.length && !(await confirmar('Começar um novo balanço?', { titulo: 'Novo balanço', ok: 'Descartar e começar de novo', perigo: true, detalhe: 'Os produtos já lançados neste balanço serão descartados (nada foi salvo ainda).' }))) return;
      itens.length = 0; atual = null; inpProd.value = ''; inpQtd.value = ''; inpCusto.value = ''; info.textContent = ''; pintarLista(); inpProd.focus();
    }

    async function cadastrar() {
      const r = await abrirCadastroProduto(null, { tipoInicial: 'produto_acabado' });
      if (r) { produtos = ordenarProdutos(await chamar('produtos:listar', { apenasAtivos: true })); pintarOpcoes(); const novo = produtos.find(p => p.id === r.id); if (novo) { escolher(novo); inpQtd.focus(); } }
    }

    async function abrirTodos() { const p = await escolherProduto(produtos); if (p) { escolher(p); inpQtd.focus(); } }

    inpProd.addEventListener('input', () => { const p = buscarProduto(produtos, inpProd.value, false); if (p) escolher(p); else { atual = null; info.textContent = ''; } });
    inpProd.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const p = atual || buscarProduto(produtos, inpProd.value, true);
      if (!p) return toast('Produto não encontrado. Use "Todos (Alt)" para ver a lista ou "+ Cadastrar produto".', 'erro');
      escolher(p); inpQtd.focus();
    });
    inpQtd.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); inpCusto.focus(); inpCusto.select(); } });
    inpCusto.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); adicionar(); } });
    let altSolo = false;
    const formAdd = h('div', { class: 'painel', style: 'padding:12px 14px;display:grid;gap:8px;flex:none;margin-bottom:10px',
      onkeydown: e => { altSolo = e.key === 'Alt'; }, onkeyup: e => { if (e.key === 'Alt' && altSolo) { altSolo = false; e.preventDefault(); rodar(null, abrirTodos); } } },
      dl,
      h('div', { style: 'display:grid;grid-template-columns:2fr auto 1fr 1fr auto;gap:8px;align-items:end' },
        campo('Produto', inpProd), h('button', { type: 'button', class: 'btn sec', style: 'height:34px', title: 'Mostrar todos os produtos (tecla Alt)', onclick: () => rodar(null, abrirTodos) }, 'Todos (Alt)'),
        campo('Quantidade em estoque', inpQtd), campo('Custo unitário (R$)', inpCusto),
        h('button', { type: 'button', class: 'btn', style: 'height:34px', onclick: adicionar }, '+ Adicionar')),
      info);

    pintarOpcoes(); pintarLista();
    raiz.append(
      cabecalho('Balanço', 'Confira o estoque produto por produto: informe a quantidade que tem hoje e o custo.',
        h('button', { class: 'btn sec', onclick: () => rodar(null, cadastrar) }, '+ Cadastrar produto'), h('button', { class: 'btn sec', onclick: () => rodar(null, novoBalanco) }, 'Novo balanço'), btnSalvar),
      formAdd, h('div', { class: 'cart-tit', style: 'margin-bottom:6px' }, h('b', {}, 'Produtos do balanço'), resumo), lista);
    // ao voltar para a aba: o balanço em andamento continua; só a lista de produtos é renovada
    raiz.refrescar = async () => { produtos = ordenarProdutos(await chamar('produtos:listar', { apenasAtivos: true })); pintarOpcoes(); };
    setTimeout(() => inpProd.focus(), 50);
  }
};
