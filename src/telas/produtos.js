const UNIDADES_COMUNS = ['un', 'kg', 'g', 'L', 'mL', 'm', 'cx', 'pç', 'pct', 'par', 'kit'];

Telas.produtos = {
  titulo: 'Produtos e estoque',
  async montar(raiz, params) {
    const f = { tipo: '', busca: '', baixo: !!params.baixo, inativos: false };
    const lista = h('div', { class: 'lista-flex' }, carregando());

    // ---------------------------------------------------------- aba Produtos
    const tabs = [['', 'Todos'], ['produto_acabado', 'Produtos']];
    if (usaProducao()) tabs.push(['materia_prima', 'Matérias-primas']);
    const abas = h('div', { class: 'abas' }, tabs.map(([v, t]) =>
      h('button', { type: 'button', class: v === f.tipo ? 'ativa' : '', onclick: e => { f.tipo = v; abas.querySelectorAll('button').forEach(b => b.classList.toggle('ativa', b === e.currentTarget)); carregar(); } }, t)));
    const busca = entrada('search', { placeholder: 'Nome, código ou código de barras', oninput: debounce(e => { f.busca = e.target.value; carregar(); }) });
    const baixo = entrada('checkbox', { onchange: e => { f.baixo = e.target.checked; carregar(); } });
    baixo.checked = f.baixo;
    const inativos = entrada('checkbox', { onchange: e => { f.inativos = e.target.checked; carregar(); } });

    async function carregar() {
      try {
        const linhas = ordenarProdutos(await chamar('produtos:listar', { tipo: f.tipo, busca: f.busca, baixo: f.baixo, apenasAtivos: !f.inativos }));
        lista.replaceChildren(
          tabela({
            linhas, vazioTitulo: 'Nenhum produto encontrado', vazioTexto: f.busca || f.baixo ? 'Ajuste os filtros.' : 'Clique em "+ Novo produto" para cadastrar o primeiro.',
            classeLinha: p => p.ativo ? '' : 'cancelada',
            colunas: [
              { t: 'Código', k: 'codigo', cls: 'nowrap' },
              { t: 'Produto', f: p => h('div', {}, h('b', {}, p.nome), p.ativo ? null : h('span', { class: 'suave' }, ' (inativo)'), detalhesProduto(p, 6) ? h('div', { class: 'suave' }, detalhesProduto(p, 6)) : null) },
              { t: 'Tipo', f: p => chip(ROTULO_TIPO_PROD[p.tipo], p.tipo === 'materia_prima' ? '' : 'ok') },
              { t: 'Em estoque', dir: true, f: p => h('span', { class: 'nowrap' }, p.baixo ? chip(Number(p.estoque) < 0 ? 'Negativo' : 'Baixo', Number(p.estoque) <= 0 ? 'perigo' : 'aviso') : null, ' ', `${qtd(p.estoque)} ${p.unidade}`) },
              { t: 'Mínimo', dir: true, f: p => Number(p.estoque_minimo) ? qtd(p.estoque_minimo) : '—' },
              { t: 'Custo médio', dir: true, k: 'custo_medio', fmt: 'moeda4' },
              { t: 'Preço de venda', dir: true, f: p => Number(p.preco_venda) ? moeda(p.preco_venda) : '—' },
              { t: '', cls: 'acoes', f: p => h('span', {},
                h('button', { class: 'btn sec mini', onclick: () => ir('movimentos', { produto: p }) }, 'Histórico'),
                h('button', { class: 'btn sec mini', onclick: () => rodar(null, () => editar(p)) }, 'Editar')) }
            ]
          }),
          h('p', { class: 'rodape-lista' }, `${linhas.length} ${linhas.length === 1 ? 'item' : 'itens'}`));
      } catch (e) { lista.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
    }

    // Cadastro e edição no mesmo formulário
    async function editar(p) {
      const novo = !p;
      const ramo = ramoAtual();
      p = p || { tipo: f.tipo === 'materia_prima' ? 'materia_prima' : 'produto_acabado', unidade: ramo.unidades[0] || 'un', ativo: 1 };
      let idAtual = p.id || null;
      const permiteProducao = usaProducao();
      const materiais = permiteProducao ? ordenarProdutos(await chamar('produtos:listar', { tipo: 'materia_prima', apenasAtivos: true })) : [];
      const receitaAtual = !novo && permiteProducao && p.tipo === 'produto_acabado' ? await chamar('produtos:receita-ler', { produto_id: p.id }) : [];

      const tipo = seletor([['produto_acabado', 'Produto'], ['materia_prima', 'Matéria-prima']], p.tipo);
      const codigo = entrada('text', { value: p.codigo || '', maxlength: 40, placeholder: novo ? 'Automático' : '' });
      const nome = entrada('text', { value: p.nome || '', required: true, maxlength: 150 });
      const un = entrada('text', { value: p.unidade, list: 'dlUnidades', maxlength: 8, required: true });
      const custo = entrada('number', { step: 'any', min: '0', value: p.custo_medio ?? 0 });
      const preco = entrada('number', { step: 'any', min: '0', value: p.preco_venda ?? 0 });
      const minimo = entrada('number', { step: 'any', min: '0', value: p.estoque_minimo ?? 0 });
      const inicial = entrada('number', { step: 'any', min: '0', value: 0 });
      const ativo = entrada('checkbox'); ativo.checked = !!p.ativo;

      // campos do ramo (só para produto)
      const areaExtras = h('div', {});
      let extrasRef = null, valoresExtras = extrasDe(p);

      // produção própria: marcando, aparece a lista de matérias-primas gastas em 1 unidade
      const propria = entrada('checkbox'); propria.checked = receitaAtual.length > 0;
      const custoEl = h('strong', {}, moeda(0));
      let ed = null;
      const atualizarCusto = () => {
        if (!ed) return;
        try { custoEl.textContent = moeda(ed.obter().reduce((s, i) => s + i.quantidade * Number((materiais.find(x => x.id === i.produto_id) || {}).custo_medio || 0), 0)); } catch (_) {}
      };
      if (permiteProducao && materiais.length) ed = editorItens({ produtos: materiais, modo: 'receita', itens: receitaAtual.map(r => ({ produto_id: r.insumo_id, quantidade: r.quantidade })), aoMudar: atualizarCusto });
      const areaReceita = h('div', { class: 'painel secao', style: 'gap:10px' },
        h('h3', {}, 'Matéria-prima usada para fazer 1 unidade'),
        h('p', { class: 'suave' }, 'Escolha cada matéria-prima e a quantidade gasta em 1 unidade deste produto. Ex.: 0,3 kg de farinha. Na hora de produzir, o sistema desconta do estoque sozinho.'),
        ed ? ed.el : h('div', { class: 'aviso-box' }, 'Você ainda não cadastrou matérias-primas. Cadastre-as primeiro (tipo "Matéria-prima") e depois volte aqui para montar a receita.'),
        ed ? h('div', { class: 'totais', style: 'margin-top:0' }, h('span', { class: 'suave' }, 'Custo estimado de 1 unidade: '), custoEl) : null);
      atualizarCusto();
      const blocoPropria = h('label', { class: 'marcar' }, propria, h('b', {}, 'Produção própria'), h('span', { class: 'suave' }, ' — eu mesmo produzo este produto'));

      const pintar = () => {
        const ehProduto = tipo.value === 'produto_acabado';
        if (extrasRef) valoresExtras = extrasRef.valores();
        extrasRef = ehProduto && ramo.produto.length ? camposDoRamo(ramo.produto, valoresExtras) : null;
        areaExtras.replaceChildren(...(extrasRef ? [h('h3', {}, 'Detalhes do produto'), extrasRef.el] : []));
        blocoPropria.hidden = !(ehProduto && permiteProducao);
        areaReceita.hidden = !(ehProduto && permiteProducao && propria.checked);
      };
      tipo.addEventListener('change', pintar); propria.addEventListener('change', pintar);
      pintar();

      const mostraTipo = permiteProducao || p.tipo === 'materia_prima';
      const excluir = !novo && ehAdmin() ? h('button', { type: 'button', class: 'btn sec', style: 'color:var(--tijolo)', onclick: async () => {
        const ok = await confirmar(`Excluir "${p.nome}"?`, { titulo: 'Excluir produto', ok: 'Excluir produto', perigo: true,
          detalhe: 'Só é possível excluir produtos que nunca tiveram movimentação. Se ele já foi vendido, comprado ou produzido, desative-o (desmarque "Produto ativo").' });
        if (!ok) return;
        await rodar(null, async () => { await chamar('produtos:excluir', { id: p.id }); toast('Produto excluído.', 'ok'); [...document.querySelectorAll('dialog.modal')].pop()?.close(); carregar(); });
      } }, 'Excluir produto') : null;

      const ok = await modal({
        titulo: novo ? 'Novo produto' : `Editar ${p.nome}`, largo: true, salvar: novo ? 'Cadastrar' : 'Salvar', extra: excluir,
        subtitulo: novo && ramo.dicaProduto ? ramo.dicaProduto : null,
        corpo: h('div', { class: 'modal-corpo', style: 'padding:0' },
          h('datalist', { id: 'dlUnidades' }, [...new Set([...ramo.unidades, ...UNIDADES_COMUNS])].map(u => h('option', { value: u }))),
          h('div', { class: 'linha-campos', style: 'grid-template-columns: 1fr 2fr 1fr' }, mostraTipo ? campo('Tipo', tipo) : h('div'), campo('Nome', nome), campo('Código', codigo, novo ? 'Vazio = número automático' : null)),
          h('div', { class: 'linha-campos' }, campo('Unidade', un, 'un, kg, L…'), campo('Preço de venda (R$)', preco), campo(novo ? 'Custo (R$)' : 'Custo médio (R$)', custo, novo ? 'Quanto custa cada unidade' : 'Atualizado a cada compra'),
            campo('Estoque mínimo', minimo, 'Avisa no Início quando ficar abaixo'), novo ? campo('Quanto você já tem hoje', inicial, 'Quantidade em estoque agora') : h('div')),
          blocoPropria, areaReceita, areaExtras,
          novo ? null : h('label', { class: 'marcar' }, ativo, 'Produto ativo (inativos não aparecem nas vendas e compras)')),
        aoSalvar: async () => {
          const ehProduto = tipo.value === 'produto_acabado';
          const r = await chamar('produtos:salvar', { id: idAtual, tipo: tipo.value, codigo: codigo.value, nome: nome.value, unidade: un.value,
            custo_medio: numero(custo.value), preco_venda: numero(preco.value), estoque_minimo: numero(minimo.value), estoque_inicial: numero(inicial.value),
            extras: ehProduto && extrasRef ? extrasRef.valores() : null, ativo: idAtual && !ativo.checked ? 0 : 1 });
          idAtual = r.id; codigo.value = r.codigo || codigo.value; // se a receita falhar, tentar de novo não duplica o produto
          if (ehProduto && permiteProducao) await chamar('produtos:receita-salvar', { produto_id: idAtual, itens: propria.checked && ed ? ed.obter() : [] });
        }
      });
      if (ok) { toast(novo ? 'Produto cadastrado.' : 'Produto atualizado.', 'ok'); carregar(); recarregarBalanco(); }
    }

    // ---------------------------------------------------------- aba Balanço
    // Conferência do estoque: informe a quantidade e o custo de cada produto e salve de uma vez
    const bal = { busca: '', tipo: '' };
    const balLista = h('div', { class: 'lista-flex balanco-tela' }, carregando());
    let balLinhas = [];
    async function recarregarBalanco() {
      try {
        const dados = ordenarProdutos(await chamar('produtos:listar', { apenasAtivos: true, tipo: bal.tipo, busca: bal.busca }));
        balLinhas = dados.map(p => ({ p, q: entrada('number', { step: 'any', min: '0', value: Number(p.estoque), style: 'width:110px' }), c: entrada('number', { step: 'any', min: '0', value: Number(p.custo_medio), style: 'width:110px' }) }));
        balLinhas.forEach(l => [l.q, l.c].forEach(i => i.addEventListener('input', () => { const mudou = numero(l.q.value) !== Number(l.p.estoque) || numero(l.c.value) !== Number(l.p.custo_medio); l.tr.style.background = mudou ? 'var(--ambar-bg)' : ''; })));
        const corpo = tabela({ linhas: balLinhas, vazioTitulo: 'Nenhum produto cadastrado', vazioTexto: 'Use "+ Cadastrar produto" para incluir o primeiro.', colunas: [
          { t: 'Código', f: l => l.p.codigo, cls: 'nowrap' },
          { t: 'Produto', f: l => h('div', {}, h('b', {}, l.p.nome), detalhesProduto(l.p, 3) ? h('div', { class: 'suave' }, detalhesProduto(l.p, 3)) : null) },
          { t: 'Tipo', f: l => chip(ROTULO_TIPO_PROD[l.p.tipo], l.p.tipo === 'materia_prima' ? '' : 'ok') },
          { t: 'No sistema', dir: true, f: l => `${qtd(l.p.estoque)} ${l.p.unidade}` },
          { t: 'Quantidade contada', dir: true, f: l => l.q },
          { t: 'Custo unitário (R$)', dir: true, f: l => l.c }] });
        balLista.replaceChildren(corpo, h('p', { class: 'rodape-lista' }, 'Altere a quantidade ou o custo e clique em "Salvar balanço". As linhas alteradas ficam em destaque.'));
        // guarda a linha <tr> de cada item para o destaque
        [...corpo.querySelectorAll('tbody tr')].forEach((tr, i) => { if (balLinhas[i]) balLinhas[i].tr = tr; });
      } catch (e) { balLista.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
    }
    async function salvarBalanco() {
      const itens = balLinhas.filter(l => numero(l.q.value) !== Number(l.p.estoque) || numero(l.c.value) !== Number(l.p.custo_medio)).map(l => ({ produto_id: l.p.id, quantidade: numero(l.q.value), custo: numero(l.c.value) }));
      if (!itens.length) return toast('Nada foi alterado.');
      const ok = await confirmar(`Salvar o balanço de ${itens.length} ${itens.length === 1 ? 'produto' : 'produtos'}?`, { titulo: 'Salvar balanço', ok: 'Salvar balanço', detalhe: 'O estoque e o custo serão ajustados e cada diferença fica registrada no histórico do estoque.' });
      if (!ok) return;
      await rodar(null, async () => { const r = await chamar('produtos:balanco', { itens }); toast(`Balanço salvo (${r.alterados} ajustes).`, 'ok'); await recarregarBalanco(); carregar(); });
    }
    const balBusca = entrada('search', { placeholder: 'Nome ou código', oninput: debounce(e => { bal.busca = e.target.value; recarregarBalanco(); }) });
    const balTipo = seletor([['', 'Todos'], ['produto_acabado', 'Produtos'], ...(usaProducao() ? [['materia_prima', 'Matérias-primas']] : [])], '', { onchange: e => { bal.tipo = e.target.value; recarregarBalanco(); } });
    const viewBalanco = h('div', { class: 'tela', style: 'flex:1;min-height:0', hidden: true },
      h('div', { class: 'filtros' }, campo('Mostrar', balTipo), h('label', { class: 'campo busca' }, h('span', { class: 'rot' }, 'Buscar'), balBusca),
        h('div', { style: 'margin-left:auto;display:flex;gap:8px' },
          h('button', { class: 'btn sec', onclick: () => rodar(null, () => editar(null)) }, '+ Cadastrar produto'),
          h('button', { class: 'btn', onclick: salvarBalanco }, 'Salvar balanço'))),
      balLista);

    // ---------------------------------------------------------- montagem
    const viewProdutos = h('div', { class: 'tela', style: 'flex:1;min-height:0' },
      h('div', { class: 'filtros' }, abas, h('label', { class: 'campo busca' }, h('span', { class: 'rot' }, 'Buscar'), busca),
        h('label', { class: 'marcar' }, baixo, 'Só abaixo do mínimo'), h('label', { class: 'marcar' }, inativos, 'Mostrar inativos')),
      lista);
    let aba = 'produtos';
    const subAbas = h('div', { class: 'abas' }, [['produtos', 'Produtos'], ['balanco', 'Balanço']].map(([id, t]) => h('button', { type: 'button', class: id === aba ? 'ativa' : '', onclick: e => {
      aba = id; subAbas.querySelectorAll('button').forEach(b => b.classList.toggle('ativa', b === e.currentTarget));
      viewProdutos.hidden = id !== 'produtos'; viewBalanco.hidden = id !== 'balanco';
      animar(id === 'produtos' ? viewProdutos : viewBalanco);
      if (id === 'balanco') recarregarBalanco();
    } }, t)));

    raiz.append(
      cabecalho('Produtos e estoque', 'Tudo o que você vende, com a quantidade que tem guardada.', subAbas, h('button', { class: 'btn', onclick: () => rodar(null, () => editar(null)) }, '+ Novo produto')),
      viewProdutos, viewBalanco);
    raiz.refrescar = async () => { await carregar(); if (aba === 'balanco') await recarregarBalanco(); };
    await carregar();
    if (params.novo) editar(null).catch(falha);
    if (params.ficha) { const p = (await chamar('produtos:listar', {})).find(x => x.id === params.ficha); if (p) editar(p).catch(falha); }
  }
};
