// Contas a receber / a pagar (mesma tela) e fluxo de caixa
function criarTelaLancamentos(tipo) {
  const rec = tipo === 'receber';
  const n = rec
    ? { titulo: 'A receber', sub: 'Vendas a prazo e outras receitas. Dê baixa quando o dinheiro entrar.', novo: 'Nova receita', baixa: 'Receber', parceiro: 'Cliente', tipoParceiro: 'cliente', pago: 'Recebido' }
    : { titulo: 'A pagar', sub: 'Compras a prazo e despesas. Dê baixa quando o pagamento sair.', novo: 'Nova despesa', baixa: 'Pagar', parceiro: 'Fornecedor', tipoParceiro: 'fornecedor', pago: 'Pago' };
  return {
    titulo: n.titulo,
    async montar(raiz) {
      const f = { situacao: 'aberto', de: '', ate: '', busca: '' };
      const lista = h('div', { class: 'lista-flex' }, carregando());
      const resumo = h('div', { class: 'livro', style: 'grid-template-columns: repeat(3, 1fr)' });
      const sit = seletor([['aberto', 'Em aberto'], ['vencido', 'Vencidos'], ['pago', n.pago + 's'], ['', 'Todos'], ['cancelado', 'Cancelados']], 'aberto', { onchange: e => { f.situacao = e.target.value; carregar(); } });
      const de = entrada('date', { onchange: e => { f.de = e.target.value; carregar(); } });
      const ate = entrada('date', { onchange: e => { f.ate = e.target.value; carregar(); } });
      const busca = entrada('search', { placeholder: 'Descrição ou ' + n.parceiro.toLowerCase(), oninput: debounce(e => { f.busca = e.target.value; carregar(); }) });

      async function carregar() {
        try {
          const linhas = await chamar('fin:listar', { tipo, ...f });
          const total = linhas.reduce((s, l) => s + Number(l.valor), 0);
          const venc = linhas.filter(l => Number(l.vencido)).reduce((s, l) => s + Number(l.valor), 0);
          resumo.replaceChildren(
            h('div', {}, h('div', { class: 'rot' }, 'Total da lista'), h('div', { class: 'val' }, moeda(total)), h('div', { class: 'det' }, `${linhas.length} ${linhas.length === 1 ? 'lançamento' : 'lançamentos'}`)),
            h('div', {}, h('div', { class: 'rot' }, 'Vencido'), h('div', { class: 'val ' + (venc ? 'neg' : '') }, moeda(venc)), h('div', { class: 'det' }, venc ? 'Precisa de atenção' : 'Nada vencido na lista')),
            h('div', {}, h('div', { class: 'rot' }, 'Próximo vencimento'), h('div', { class: 'val' }, (linhas.find(l => l.status === 'aberto' && !Number(l.vencido)) || {}).vencimento ? dataBR(linhas.find(l => l.status === 'aberto' && !Number(l.vencido)).vencimento) : '—'), h('div', { class: 'det' }, 'Entre os em aberto')));
          lista.replaceChildren(tabela({
            linhas, vazioTitulo: 'Nada por aqui', vazioTexto: f.situacao === 'aberto' ? 'Nenhum lançamento em aberto.' : 'Nenhum lançamento com esses filtros.',
            classeLinha: l => l.status === 'cancelado' ? 'cancelada' : '',
            colunas: [
              { t: 'Vencimento', cls: 'nowrap', f: l => h('span', {}, dataBR(l.vencimento), ' ', Number(l.vencido) ? chip('Vencido', 'perigo') : null) },
              { t: 'Descrição', f: l => h('div', {}, h('b', {}, l.descricao), l.doc_tipo ? h('div', { class: 'suave' }, `Gerado por ${l.doc_tipo === 'venda' ? 'venda' : 'compra'} #${l.doc_id}`) : null) },
              { t: n.parceiro, f: l => l.parceiro || '—' },
              { t: 'Categoria', f: l => l.categoria || '—' },
              { t: 'Valor', dir: true, f: l => h('b', {}, moeda(l.valor)) },
              { t: 'Situação', f: l => l.status === 'pago' ? chip(`${n.pago} ${dataBR(l.pago_em)}`, 'ok') : l.status === 'cancelado' ? chip('Cancelado') : Number(l.vencido) ? chip('Vencido', 'perigo') : chip('Em aberto', 'aviso') },
              { t: '', cls: 'acoes', f: l => h('span', {},
                l.status === 'aberto' ? h('button', { class: 'btn mini', onclick: () => baixar(l) }, n.baixa) : null,
                l.status === 'aberto' && !l.doc_tipo ? h('button', { class: 'btn sec mini', onclick: () => editar(l) }, 'Editar') : null,
                l.status === 'aberto' && !l.doc_tipo ? h('button', { class: 'btn sec mini', onclick: () => cancelar(l) }, 'Cancelar') : null,
                l.status === 'pago' && ehAdmin() ? h('button', { class: 'btn sec mini', onclick: () => reabrir(l) }, 'Reabrir') : null) }
            ]
          }));
        } catch (e) { lista.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
      }

      async function baixar(l) {
        const data = entrada('date', { value: hojeISO(), required: true });
        const forma = seletor(Object.entries(ROTULO_FORMA).filter(([k]) => k !== 'prazo'), 'pix');
        const ok = await modal({
          titulo: `${n.baixa} ${moeda(l.valor)}`, subtitulo: l.descricao, salvar: 'Confirmar ' + (rec ? 'recebimento' : 'pagamento'),
          corpo: h('div', { class: 'linha-campos dois' }, campo('Data', data), campo('Forma', forma)),
          aoSalvar: () => chamar('fin:baixar', { id: l.id, data: data.value, forma: forma.value })
        });
        if (ok) { toast(rec ? 'Recebimento registrado.' : 'Pagamento registrado.', 'ok'); carregar(); }
      }

      async function editar(l) {
        const novo = !l;
        const parceiros = await chamar('parceiros:listar', { tipo: n.tipoParceiro, apenasAtivos: true });
        const desc = entrada('text', { value: l ? l.descricao : '', required: true, maxlength: 200 });
        const valor = entrada('number', { value: l ? l.valor : '', step: 'any', min: '0.01', required: true });
        const venc = entrada('date', { value: l ? String(l.vencimento).slice(0, 10) : hojeISO(), required: true });
        const parc = seletor([['', '— Nenhum —'], ...parceiros.map(p => [p.id, p.nome])], l && l.parceiro_id ? l.parceiro_id : '');
        const cat = entrada('text', { value: l && l.categoria ? l.categoria : '', list: 'dlCategorias', maxlength: 40, placeholder: 'Escolha ou digite' });
        const sugestoes = rec ? ['Vendas', 'Outras receitas'] : ['Aluguel', 'Energia', 'Água', 'Internet', 'Telefone', 'Salários', 'Impostos', 'Marketing', 'Transporte', 'Embalagem', 'Manutenção', 'Material de escritório', 'Outras despesas'];
        const ok = await modal({
          titulo: novo ? n.novo : 'Editar lançamento', salvar: novo ? 'Lançar' : 'Salvar',
          corpo: h('div', { class: 'modal-corpo', style: 'padding:0' }, campo('Descrição', desc),
            h('datalist', { id: 'dlCategorias' }, sugestoes.map(x => h('option', { value: x }))),
            h('div', { class: 'linha-campos dois' }, campo('Valor (R$)', valor), campo('Vencimento', venc)),
            h('div', { class: 'linha-campos dois' }, campo(n.parceiro, parc), campo('Categoria', cat, rec ? 'Para o dashboard' : 'Ajuda a ver para onde vai o dinheiro'))),
          aoSalvar: () => chamar('fin:salvar', { id: l && l.id, tipo, descricao: desc.value, valor: numero(valor.value), vencimento: venc.value, parceiro_id: parc.value || null, categoria: cat.value })
        });
        if (ok) { toast('Lançamento salvo.', 'ok'); carregar(); }
      }

      async function cancelar(l) {
        if (await confirmar(`Cancelar "${l.descricao}"?`, { titulo: 'Cancelar lançamento', ok: 'Cancelar lançamento', perigo: true }))
          await rodar(null, async () => { await chamar('fin:cancelar', { id: l.id }); toast('Lançamento cancelado.', 'ok'); carregar(); });
      }
      async function reabrir(l) {
        if (await confirmar(`Reabrir "${l.descricao}"?`, { titulo: 'Reabrir lançamento', ok: 'Reabrir', detalhe: 'O valor deixa de contar no caixa até uma nova baixa.' }))
          await rodar(null, async () => { await chamar('fin:reabrir', { id: l.id }); toast('Lançamento reaberto.', 'ok'); carregar(); });
      }

      raiz.append(
        cabecalho(n.titulo, n.sub, h('button', { class: 'btn', onclick: () => rodar(null, () => editar(null)) }, '+ ' + n.novo)),
        resumo,
        h('div', { class: 'filtros' }, campo('Situação', sit), campo('Vencimento de', de), campo('até', ate), h('label', { class: 'campo busca' }, h('span', { class: 'rot' }, 'Buscar'), busca)),
        lista);
      raiz.refrescar = carregar;
      await carregar();
    }
  };
}
Telas.receber = criarTelaLancamentos('receber');
Telas.pagar = criarTelaLancamentos('pagar');

Telas.fluxo = {
  titulo: 'Caixa',
  async montar(raiz) {
    const f = { de: inicioMesISO(), ate: hojeISO() };
    const resumo = h('div', { class: 'livro', style: 'grid-template-columns: repeat(4, 1fr)' });
    const lista = h('div', { class: 'lista-flex' }, carregando());
    const de = entrada('date', { value: f.de, onchange: e => { f.de = e.target.value; carregar(); } });
    const ate = entrada('date', { value: f.ate, onchange: e => { f.ate = e.target.value; carregar(); } });
    let ultimo = null;

    async function carregar() {
      try {
        const r = await chamar('fin:fluxo', f);
        const ent = r.linhas.reduce((s, l) => s + Number(l.entradas), 0), sai = r.linhas.reduce((s, l) => s + Number(l.saidas), 0);
        ultimo = r;
        resumo.replaceChildren(
          h('div', {}, h('div', { class: 'rot' }, 'Saldo inicial'), h('div', { class: 'val' }, moeda(r.saldo_inicial))),
          h('div', {}, h('div', { class: 'rot' }, 'Entradas'), h('div', { class: 'val pos' }, moeda(ent))),
          h('div', {}, h('div', { class: 'rot' }, 'Saídas'), h('div', { class: 'val neg' }, moeda(sai))),
          h('div', {}, h('div', { class: 'rot' }, 'Saldo final'), h('div', { class: 'val ' + (r.saldo_final < 0 ? 'neg' : '') }, moeda(r.saldo_final))));
        lista.replaceChildren(tabela({
          linhas: r.linhas, vazioTitulo: 'Sem movimentação de caixa no período', vazioTexto: 'Só entram aqui lançamentos com baixa (recebidos e pagos).',
          colunas: [
            { t: 'Dia', f: l => dataBR(l.dia) },
            { t: 'Entradas', dir: true, f: l => Number(l.entradas) ? h('span', { class: 'pos' }, moeda(l.entradas)) : '—' },
            { t: 'Saídas', dir: true, f: l => Number(l.saidas) ? h('span', { class: 'neg' }, moeda(l.saidas)) : '—' },
            { t: 'Saldo acumulado', dir: true, f: l => h('b', {}, moeda(l.saldo)) }]
        }));
      } catch (e) { lista.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
    }
    const exp = tipo => rodar(null, async () => {
      if (!ultimo) return;
      await exportar(tipo, { titulo: 'Caixa', periodo: `${dataBR(f.de)} a ${dataBR(f.ate)}`, colunas: [
        { t: 'Dia', k: 'dia', f: 'data' }, { t: 'Entradas', k: 'entradas', f: 'moeda' }, { t: 'Saídas', k: 'saidas', f: 'moeda' }, { t: 'Saldo acumulado', k: 'saldo', f: 'moeda' }], linhas: ultimo.linhas });
    });
    raiz.append(
      cabecalho('Caixa', 'O dinheiro que realmente entrou e saiu, dia a dia.',
        h('button', { class: 'btn sec', onclick: () => exp('csv') }, 'Exportar CSV'), h('button', { class: 'btn sec', onclick: () => exp('pdf') }, 'Exportar PDF')),
      resumo, h('div', { class: 'filtros' }, campo('De', de), campo('Até', ate)), lista);
    raiz.refrescar = carregar;
    await carregar();
  }
};
