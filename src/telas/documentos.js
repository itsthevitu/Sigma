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
      const lista = h('div', { class: 'lista-flex' }, carregando());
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
            venda ? { t: 'Entrega', f: l => l.entrega ? h('span', { class: 'nowrap' }, dataBR(l.entrega), ' ', l.entregue ? chip('Entregue', 'ok') : null) : '—' } : null,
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
        const marcarEntregue = venda && d.entrega && !Number(d.entregue) && d.status === 'ativa' ? h('button', { type: 'button', class: 'btn sec', onclick: () => rodar(null, async () => {
          await chamar('vendas:entregar', { id: d.id }); toast('Entrega marcada como feita.', 'ok'); dlgFechar(); carregar();
        }) }, 'Marcar como entregue') : null;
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
          venda && d.pagamentos && d.pagamentos.length ? tabela({ colunas: [{ t: 'Forma de pagamento', f: p => ROTULO_FORMA[p.forma] || p.forma }, { t: 'Detalhe', f: p => h('span', { class: 'suave' }, p.detalhe || '') }, { t: 'Valor', dir: true, f: p => moeda(p.valor) }], linhas: d.pagamentos }) : null,
          venda ? detalhesExtrasVenda(d) : null,
          d.obs ? h('p', { class: 'suave' }, `Obs.: ${d.obs}`) : null);
        const dlg = modal({ titulo: `${nomes.titulo.slice(0, -1)} #${d.id}`, largo: true, salvar: null, cancelar: 'Fechar', corpo, extra: venda ? h('span', { style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' }, cancelar, marcarEntregue, barraImpressao(d.id)) : h('span', {}, cancelar, ' ', pdf) });
        dlgFechar = () => document.querySelector('dialog.modal')?.close();
        await dlg;
      }

      // nova compra (entrada de mercadoria): marque se já foi paga
      async function nova() {
        const [prods, parceiros] = await Promise.all([chamar('produtos:listar', { apenasAtivos: true }), chamar('parceiros:listar', { tipo: 'fornecedor', apenasAtivos: true })]);
        const forn = seletor([['', nomes.semParceiro], ...parceiros.map(p => [p.id, p.nome])], '');
        const pago = entrada('checkbox'); pago.checked = true;
        const forma = seletor(FORMAS_AGORA.map(f => [f, ROTULO_FORMA[f]]), 'pix');
        const futura = seletor(FORMAS_AGORA.map(f => [f, ROTULO_FORMA[f]]), 'boleto');
        const parcelas = entrada('number', { min: '1', max: '24', step: '1', value: 1 });
        const venc = entrada('date', { value: hojeISO(30) });
        const obs = entrada('text', { maxlength: 250 });
        const totalEl = h('span', { class: 'grande' });
        const blocoPago = h('div', {}, campo('Forma de pagamento', forma));
        const blocoPrazo = h('div', { class: 'linha-campos' }, campo('Será pago depois em', futura), campo('Parcelas', parcelas, 'De 30 em 30 dias'), campo('Vencimento da 1ª parcela', venc));
        let ed = null;
        const mostrar = () => { blocoPago.hidden = !pago.checked; blocoPrazo.hidden = pago.checked; };
        pago.addEventListener('change', mostrar); mostrar();
        ed = editorItens({ produtos: ordenarProdutos(prods), modo: 'compra', aoMudar: () => { if (ed) totalEl.textContent = moeda(ed.total()); } });
        totalEl.textContent = moeda(0);
        const ok = await modal({
          titulo: nomes.novo, largo: true, salvar: nomes.registrar,
          corpo: h('div', { class: 'modal-corpo', style: 'padding:0' },
            campo(nomes.rotParceiro, forn), ed.el,
            h('div', { class: 'painel', style: 'padding:10px 12px;display:grid;gap:8px' },
              h('label', { class: 'marcar' }, pago, h('b', {}, 'Já foi pago')), blocoPago, blocoPrazo),
            campo('Observação', obs),
            h('div', { class: 'totais' }, totalEl)),
          aoSalvar: async () => {
            const itens = ed.obter();
            if (!itens.length) throw new Error('Adicione pelo menos um item.');
            const base = { fornecedor_id: forn.value || null, obs: obs.value, itens };
            const r = await chamar('compras:salvar', pago.checked ? { ...base, forma: forma.value }
              : { ...base, forma: 'prazo', forma_futura: futura.value, parcelas: numero(parcelas.value), vencimento: venc.value });
            toast(`Compra #${r.id} registrada — ${moeda(r.total)}${pago.checked ? ' (paga)' : ' (a pagar)'}.`, 'ok');
          }
        });
        if (ok) carregar();
      }

      raiz.append(
        cabecalho(nomes.titulo, nomes.sub, h('button', { class: 'btn', onclick: () => (opcoes.aoNovo ? opcoes.aoNovo() : rodar(null, nova)) }, '+ ' + nomes.novo)),
        h('div', { class: 'filtros' }, campo('De', de), campo('Até', ate), campo('Situação', st), h('label', { class: 'campo busca' }, h('span', { class: 'rot' }, 'Buscar'), busca)),
        lista);
      raiz.refrescar = carregar;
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
  const entrega = d.entrega || ex.entrega;
  if (!entrega) return null;
  return h('div', { class: 'painel', style: 'padding:10px 14px' }, h('span', { class: 'suave' }, 'Data de entrega: '), h('b', {}, dataBR(entrega)), ' ', Number(d.entregue) ? chip('Entregue', 'ok') : chip('A entregar', 'aviso'));
}
