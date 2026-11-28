const RELATORIOS = [
  ['estoque', 'Posição de estoque', 'Saldo e valor de cada produto ativo.', false],
  ['movimentacoes', 'Movimentações de estoque', 'Todas as entradas e saídas do período.', true],
  ['vendas', 'Vendas por período', 'Vendas ativas com desconto e lucro bruto.', true],
  ['vendas_produto', 'Vendas por produto', 'Quantidade, receita e lucro de cada produto.', true],
  ['compras', 'Compras por período', 'Compras ativas por fornecedor.', true],
  ['producao', 'Produção por período', 'Ordens concluídas com custo unitário.', true],
  ['despesas', 'Despesas por categoria', 'Quanto foi pago em cada tipo de despesa.', true],
  ['fluxo', 'Fluxo de caixa', 'Entradas e saídas reais, com saldo acumulado.', true],
  ['inadimplencia', 'Contas a receber vencidas', 'Clientes com títulos em atraso.', false]
];

Telas.relatorios = {
  titulo: 'Relatórios',
  async montar(raiz) {
    const f = { tipo: 'estoque', de: inicioMesISO(), ate: hojeISO() };
    const resultado = h('div', {});
    const filtros = h('div', { class: 'filtros' });
    const botoes = h('div', { class: 'acoes' });
    const menu = h('div', { class: 'painel', style: 'padding:6px' });
    let atual = null;

    function pintarMenu() {
      menu.replaceChildren(...RELATORIOS.map(([id, nome, desc]) => h('button', {
        type: 'button', class: 'btn-rel' + (id === f.tipo ? ' ativo' : ''),
        style: `display:block;width:100%;text-align:left;border:0;border-radius:6px;padding:8px 10px;cursor:pointer;background:${id === f.tipo ? 'var(--sup-2)' : 'transparent'};${id === f.tipo ? 'box-shadow:inset 3px 0 0 var(--prim);' : ''}`,
        onclick: () => { f.tipo = id; pintarMenu(); pintarFiltros(); gerar(); } }, h('b', {}, nome), h('div', { class: 'suave' }, desc))));
    }
    function pintarFiltros() {
      const usa = RELATORIOS.find(r => r[0] === f.tipo)[3];
      const de = entrada('date', { value: f.de, onchange: e => { f.de = e.target.value; } });
      const ate = entrada('date', { value: f.ate, onchange: e => { f.ate = e.target.value; } });
      filtros.replaceChildren(usa ? [campo('De', de), campo('Até', ate)] : '', h('button', { class: 'btn', onclick: gerar }, 'Gerar relatório'));
      botoes.replaceChildren(
        h('button', { class: 'btn sec', onclick: () => atual && rodar(null, () => exportar('csv', atual)) }, 'Exportar CSV'),
        h('button', { class: 'btn sec', onclick: () => atual && rodar(null, () => exportar('pdf', atual)) }, 'Exportar PDF'));
    }

    async function gerar() {
      resultado.replaceChildren(carregando());
      try {
        const r = await chamar('rel:gerar', f);
        const somas = r.colunas.map(c => c.soma ? r.linhas.reduce((s, l) => s + Number(l[c.k] || 0), 0) : null);
        const totais = r.colunas.some(c => c.soma) ? r.colunas.map((c, i) => i === 0 ? 'Total' : c.soma ? formatar(c.f, somas[i]) : '') : null;
        atual = { ...r, totais };
        resultado.replaceChildren(
          h('div', { style: 'display:flex;align-items:baseline;gap:12px;margin:4px 0 10px' }, h('h2', { style: 'font-size:16px' }, r.titulo), h('span', { class: 'suave' }, r.periodo), h('span', { class: 'suave', style: 'margin-left:auto' }, `${r.linhas.length} linhas`)),
          tabela({
            linhas: r.linhas, vazioTitulo: 'Sem dados no período', vazioTexto: 'Ajuste as datas e gere novamente.', rodape: totais,
            colunas: r.colunas.map(c => ({ t: c.t, k: c.k, fmt: c.f, dir: ['moeda', 'moeda4', 'qtd'].includes(c.f) }))
          }));
      } catch (e) { atual = null; resultado.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
    }

    pintarMenu(); pintarFiltros();
    raiz.append(
      cabecalho('Relatórios', 'Escolha um relatório, ajuste o período e exporte em CSV (Excel) ou PDF.', botoes),
      h('div', { style: 'display:grid;grid-template-columns:260px 1fr;gap:18px;align-items:start' }, menu, h('div', {}, filtros, resultado)));
    await gerar();
  }
};
