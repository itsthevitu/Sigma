// Compras (entrada de matéria-prima e produtos) e Vendas compartilham a mesma estrutura de tela.
function criarTelaDocumento(tipo) {
  const venda = tipo === 'venda';
  const nomes = venda
    ? { titulo: 'Vendas', sub: 'Saída de produtos com baixa automática no estoque e lançamento no financeiro.', parceiro: 'Cliente', canal: 'vendas', novo: 'Nova venda', registrar: 'Registrar venda', rotParceiro: 'Cliente', semParceiro: 'Consumidor (sem cadastro)' }
    : { titulo: 'Compras', sub: 'Entrada de matéria-prima e produtos, com custo médio e contas a pagar.', parceiro: 'Fornecedor', canal: 'compras', novo: 'Nova compra', registrar: 'Registrar compra', rotParceiro: 'Fornecedor', semParceiro: 'Sem fornecedor' };

  return {
    titulo: nomes.titulo,
    async montar(raiz, params, opcoes = {}) {
      const f = { de: inicioMesISO(), ate: hojeISO(), status: '', busca: '' };
      const lista = h('div', {}, carregando());
      const de = entrada('date', { value: f.de, onchange: e => { f.de = e.target.value; carregar(); } });
      const ate = entrada('date', { value: f.ate, onchange: e => { f.ate = e.target.value; carregar(); } });
      const st = seletor([['', 'Todas'], ['ativa', 'Ativas'], ['cancelada', 'Canceladas']], '', { onchange: e => { f.status = e.target.value; carregar(); } });
      const busca = entrada('search', { placeholder: `${nomes.parceiro} ou nº`, oninput: debounce(e => { f.busca = e.target.value; carregar(); }) });

      async function carregar() {
        try {
          const linhas = await chamar(`${nomes.canal}:listar`, f);
          const ativas = linhas.filter(l => l.status === 'ativa');
          const soma = ativas.reduce((s, l) => s + Number(l.total), 0);
          const colunas = [
            { t: 'Nº', f: l => '#' + l.id },
            { t: 'Data', f: l => dataHora(l.criado_em), cls: 'nowrap' },
            { t: nomes.parceiro, f: l => (venda ? l.cliente : l.fornecedor) || h('span', { class: 'suave' }, nomes.semParceiro) },
            { t: 'Pagamento', f: l => ROTULO_FORMA[l.forma] || l.forma },
            { t: 'Total', dir: true, f: l => h('b', {}, moeda(l.total)) },
            venda ? { t: 'Lucro bruto', dir: true, f: l => h('span', { class: Number(l.lucro) < 0 ? 'neg' : 'pos' }, moeda(l.lucro)) } : null,
            { t: 'Situação', f: l => l.status === 'ativa' ? chip('Ativa', 'ok') : chip('Cancelada', 'perigo') },
            { t: 'Registrado por', f: l => l.usuario_nome || '—' }
          ].filter(Boolean);
          lista.replaceChildren(
            tabela({
              linhas, colunas, aoClicar: l => detalhe(l.id), classeLinha: l => l.status === 'cancelada' ? 'cancelada' : '',
              vazioTitulo: `Nenhuma ${tipo} no período`, vazioTexto: `Use "${nomes.novo}" para registrar.`
            }),
            h('p', { class: 'rodape-lista' }, `${ativas.length} ${ativas.length === 1 ? tipo + ' ativa' : tipo + 's ativas'} · total ${moeda(soma)}`));
        } catch (e) { lista.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
      }

      async function detalhe(id) {
        const d = await chamar(`${nomes.canal}:obter`, { id });
        const valor = i => venda ? i.preco_unit : i.custo_unit;
        const colunas = [
          { t: 'Produto', f: i => h('div', {}, h('b', {}, i.nome), h('div', { class: 'suave' }, i.codigo)) },
          { t: 'Quantidade', dir: true, f: i => `${qtd(i.quantidade)} ${i.unidade}` },
          { t: venda ? 'Preço unit.' : 'Custo unit.', dir: true, f: i => moeda4(valor(i)) },
          { t: 'Subtotal', dir: true, f: i => moeda(i.quantidade * valor(i)) }
        ];
        const cancelar = ehAdmin() && d.status === 'ativa' ? h('button', { type: 'button', class: 'btn sec', onclick: async () => {
          const ok = await confirmar(`Cancelar ${tipo} #${d.id}?`, { titulo: `Cancelar ${tipo}`, ok: 'Cancelar documento', perigo: true,
            detalhe: venda ? 'Os produtos voltam ao estoque e as contas a receber são canceladas.' : 'Os produtos saem do estoque e as contas a pagar são canceladas. Se algum item já foi consumido, o cancelamento é bloqueado.' });
          if (!ok) return;
          await rodar(null, async () => { await chamar(`${nomes.canal}:cancelar`, { id: d.id }); toast('Documento cancelado.', 'ok'); dlgFechar(); carregar(); });
        } }, 'Cancelar documento') : null;
        const pdf = h('button', { type: 'button', class: 'btn sec', onclick: () => rodar(null, () => exportar('pdf', {
          titulo: `${nomes.titulo.slice(0, -1)} #${d.id}`, periodo: `${nomes.parceiro}: ${(venda ? d.cliente : d.fornecedor) || nomes.semParceiro} · ${dataHora(d.criado_em)} · ${ROTULO_FORMA[d.forma]}`,
          colunas: [{ t: 'Produto', k: 'nome' }, { t: 'Quantidade', k: 'quantidade', f: 'qtd' }, { t: 'Un.', k: 'unidade' }, { t: 'Valor unit.', k: 'v', f: 'moeda4' }, { t: 'Subtotal', k: 's', f: 'moeda' }],
          linhas: d.itens.map(i => ({ ...i, v: valor(i), s: i.quantidade * valor(i) })), totais: ['', '', '', 'Total', moeda(d.total)]
        })) }, 'Exportar PDF');
        let dlgFechar = () => {};
        const corpo = h('div', { class: 'modal-corpo', style: 'padding:0' },
          h('div', { class: 'linha-campos' },
            h('div', {}, h('div', { class: 'suave' }, nomes.parceiro), h('b', {}, (venda ? d.cliente : d.fornecedor) || nomes.semParceiro)),
            h('div', {}, h('div', { class: 'suave' }, 'Data'), h('b', {}, dataHora(d.criado_em))),
            h('div', {}, h('div', { class: 'suave' }, 'Pagamento'), h('b', {}, ROTULO_FORMA[d.forma] || d.forma)),
            h('div', {}, h('div', { class: 'suave' }, 'Situação'), d.status === 'ativa' ? chip('Ativa', 'ok') : chip('Cancelada', 'perigo'))),
          tabela({ colunas, linhas: d.itens }),
          h('div', { class: 'totais' },
            venda && (Number(d.desconto) || Number(d.acrescimo)) ? h('span', { class: 'suave' }, `Subtotal ${moeda(d.subtotal)}${Number(d.desconto) ? ` · Desconto ${moeda(d.desconto)}` : ''}${Number(d.acrescimo) ? ` · Acréscimo ${moeda(d.acrescimo)}` : ''}`) : null,
            h('span', { class: 'grande' }, moeda(d.total))),
          venda ? detalhesExtrasVenda(d) : null,
          d.obs ? h('p', { class: 'suave' }, `Obs.: ${d.obs}`) : null);
        const dlg = modal({ titulo: `${nomes.titulo.slice(0, -1)} #${d.id}`, largo: true, salvar: null, cancelar: 'Fechar', corpo, extra: h('span', {}, cancelar, ' ', pdf) });
        dlgFechar = () => document.querySelector('dialog.modal')?.close();
        await dlg;
      }

      async function nova() {
        const [prods, parceiros] = await Promise.all([chamar('produtos:listar', { apenasAtivos: true }), chamar('parceiros:listar', { tipo: venda ? 'cliente' : 'fornecedor', apenasAtivos: true })]);
        const ordenados = ordenarProdutos(prods);
        const parc = seletor([['', nomes.semParceiro], ...parceiros.map(p => [p.id, p.nome])], '');
        const forma = seletor(Object.entries(ROTULO_FORMA), venda ? 'pix' : 'dinheiro');
        const parcelas = entrada('number', { min: '1', max: '24', step: '1', value: 1 });
        const venc = entrada('date', { value: hojeISO(30) });
        const desconto = entrada('number', { min: '0', step: 'any', value: 0 });
        const obs = entrada('text', { maxlength: 250 });
        const subtotalEl = h('span', { class: 'suave' }), totalEl = h('span', { class: 'grande' });
        const campoPrazo = h('div', { class: 'linha-campos dois' }, campo('Parcelas (30 em 30 dias)', parcelas), campo('Vencimento da 1ª parcela', venc));
        const totais = () => {
          const sub = ed.total(), desc = Math.min(numero(desconto.value), sub);
          subtotalEl.textContent = venda ? `Subtotal ${moeda(sub)}` : '';
          totalEl.textContent = moeda(venda ? sub - desc : sub);
        };
        let ed = null;
        ed = editorItens({ produtos: ordenados, modo: venda ? 'venda' : 'compra', aoMudar: () => ed && totais() });
        const prazo = () => { campoPrazo.hidden = forma.value !== 'prazo'; };
        forma.addEventListener('change', prazo); desconto.addEventListener('input', totais);
        prazo(); totais();
        const ok = await modal({
          titulo: nomes.novo, largo: true, salvar: nomes.registrar,
          corpo: h('div', { class: 'modal-corpo', style: 'padding:0' },
            h('div', { class: 'linha-campos dois' }, campo(nomes.rotParceiro, parc), campo('Forma de pagamento', forma)),
            campoPrazo, ed.el,
            h('div', { class: 'linha-campos dois' }, campo('Observação', obs), venda ? campo('Desconto (R$)', desconto) : h('div')),
            h('div', { class: 'totais' }, subtotalEl, totalEl)),
          aoSalvar: async () => {
            const itens = ed.obter();
            if (!itens.length) throw new Error('Adicione pelo menos um item.');
            const r = await chamar(`${nomes.canal}:salvar`, { [venda ? 'cliente_id' : 'fornecedor_id']: parc.value || null, forma: forma.value, parcelas: numero(parcelas.value), vencimento: venc.value,
              desconto: numero(desconto.value), obs: obs.value, itens });
            toast(`${nomes.titulo.slice(0, -1)} #${r.id} registrada — ${moeda(r.total)}.`, 'ok');
          }
        });
        if (ok) carregar();
      }

      raiz.append(
        cabecalho(nomes.titulo, nomes.sub, h('button', { class: 'btn', onclick: () => (opcoes.aoNovo ? opcoes.aoNovo() : rodar(null, nova)) }, '+ ' + nomes.novo)),
        h('div', { class: 'filtros' }, campo('De', de), campo('Até', ate), campo('Situação', st), h('label', { class: 'campo busca' }, h('span', { class: 'rot' }, 'Buscar'), busca)),
        lista);
      await carregar();
      if (params.novo && !opcoes.aoNovo) nova().catch(falha);
    }
  };
}
Telas.vendas = criarTelaDocumento('venda');
Telas.compras = criarTelaDocumento('compra');

// Campos específicos do ramo gravados na venda (ex.: data de entrega e personalização)
function detalhesExtrasVenda(d) {
  let ex = {};
  try { ex = JSON.parse(d.extras || '{}') || {}; } catch (_) {}
  const linhas = ramoAtual().venda.filter(c => ex[c.k]).map(c => h('div', {}, h('span', { class: 'suave' }, c.t + ': '), h('b', {}, c.tipo === 'date' ? dataBR(ex[c.k]) : ex[c.k])));
  return linhas.length ? h('div', { class: 'painel', style: 'padding:12px 14px;display:grid;gap:4px' }, linhas) : null;
}
