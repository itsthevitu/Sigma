// Dashboard completo: escolha o período e veja vendas, recebimentos e despesas.
const _fmtDia = (iso, mes) => (mes ? `${iso.slice(5, 7)}/${iso.slice(2, 4)}` : `${iso.slice(8, 10)}/${iso.slice(5, 7)}`);

// preenche os dias (ou meses) sem movimento com zero
function serieCompleta(de, ate, mes, ...series) {
  const mapas = series.map(s => new Map(s.map(x => [String(x.dia), Number(x.total)])));
  const rotulos = [];
  const cur = new Date(de + 'T12:00:00'), fim = new Date(ate + 'T12:00:00');
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (mes) { cur.setDate(1); while (cur <= fim) { rotulos.push(iso(cur).slice(0, 7)); cur.setMonth(cur.getMonth() + 1); } }
  else while (cur <= fim) { rotulos.push(iso(cur)); cur.setDate(cur.getDate() + 1); }
  return { rotulos, valores: mapas.map(m => rotulos.map(r => m.get(r) || 0)) };
}

// gráfico de colunas (uma ou duas séries)
function graficoColunas({ rotulos, series, mes }) {
  const max = Math.max(1, ...series.flatMap(s => s.valores));
  const cols = rotulos.map((r, i) => h('div', { class: 'col', title: `${_fmtDia(r, mes)}\n` + series.map(s => `${s.nome}: ${moeda(s.valores[i])}`).join('\n') },
    series.map(s => h('i', { class: s.cor, style: `height:${s.valores[i] ? Math.max(2, s.valores[i] / max * 100) : 0}%` }))));
  const passo = Math.max(1, Math.ceil(rotulos.length / 8));
  return h('div', {},
    series.length > 1 ? h('div', { class: 'legenda' }, series.map(s => h('span', {}, h('i', { class: s.cor }), s.nome))) : null,
    h('div', { class: 'grafico' }, h('div', { class: 'eixo' }, cols),
      h('div', { class: 'rotulos' }, rotulos.filter((_, i) => i % passo === 0 || i === rotulos.length - 1).map(r => h('span', {}, _fmtDia(r, mes))))));
}

// barras horizontais para rankings
function listaBarras(itens, { cor = 'c-venda', fmt = moeda, vazioTexto = 'Sem dados no período.' } = {}) {
  if (!itens.length) return h('div', { class: 'vazio' }, vazioTexto);
  const max = Math.max(1, ...itens.map(i => Number(i.valor)));
  return h('div', { class: 'hbarras' }, itens.map(i => h('div', { class: 'hbarra' },
    h('div', { class: 'topo' }, h('span', {}, i.rotulo), h('b', {}, fmt(i.valor))),
    h('div', { class: 'trilho' }, h('i', { class: cor, style: `width:${Number(i.valor) / max * 100}%` })))));
}

// variação em relação ao período anterior (inverso: quando subir é ruim, como despesas)
function variacao(atual, anterior, inverso = false) {
  if (!anterior) return atual ? h('span', { class: 'det' }, 'sem período anterior para comparar') : h('span', { class: 'det' }, '');
  const pct = (atual - anterior) / anterior * 100;
  return h('span', { class: 'det' }, h('span', { class: 'var ' + (inverso ? 'inverso ' : '') + (pct >= 0 ? 'sobe' : 'desce') }, `${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct).toFixed(0)}%`), ' vs. período anterior');
}

const kpi = (rotulo, valor, detalhe, classe = '') => h('div', { class: 'kpi' }, h('div', { class: 'rot' }, rotulo), h('div', { class: 'val ' + classe }, valor), detalhe ? (detalhe instanceof Node ? detalhe : h('div', { class: 'det' }, detalhe)) : null);
const bloco = (titulo, conteudo, acao) => h('section', { class: 'bloco' }, h('header', {}, h('h2', {}, titulo), acao || null), conteudo);

function listaVencimentos(linhas, tipo) {
  const hoje = hojeISO();
  return linhas.length ? linhas.map(l => h('div', { class: 'item-lista' },
    h('div', { class: 'princ' }, h('b', {}, l.descricao), h('span', {}, [l.parceiro, l.categoria].filter(Boolean).join(' · ') || '—')),
    h('div', { class: 'dir nowrap' }, h('b', { class: tipo === 'receber' ? 'pos' : 'neg' }, moeda(l.valor)),
      h('div', {}, String(l.vencimento).slice(0, 10) < hoje ? chip('Vencido ' + dataBR(l.vencimento), 'perigo') : h('span', { class: 'suave' }, dataBR(l.vencimento))))))
    : vazio('Nada em aberto', '');
}

const faixas = (a, rotulos) => h('div', { class: 'faixas' }, rotulos.map(([r, k]) => h('div', {}, h('div', { class: 'rot' }, r), h('div', { class: 'val' }, moeda(a[k])))));

Telas.dashboard = {
  titulo: 'Dashboard',
  async montar(raiz) {
    const f = { de: inicioMesISO(), ate: hojeISO(), aba: 'geral', atalho: 'mes' };
    const corpo = h('div', {}, carregando());
    const de = entrada('date', { value: f.de, onchange: e => { f.de = e.target.value; f.atalho = ''; pintarAtalhos(); carregar(); } });
    const ate = entrada('date', { value: f.ate, onchange: e => { f.ate = e.target.value; f.atalho = ''; pintarAtalhos(); carregar(); } });

    const mesAnt = () => { const d = new Date(); const ini = new Date(d.getFullYear(), d.getMonth() - 1, 1), fim = new Date(d.getFullYear(), d.getMonth(), 0); const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; return [iso(ini), iso(fim)]; };
    const ATALHOS = [['hoje', 'Hoje', () => [hojeISO(), hojeISO()]], ['7', '7 dias', () => [hojeISO(-6), hojeISO()]], ['mes', 'Este mês', () => [inicioMesISO(), hojeISO()]],
      ['mesant', 'Mês passado', mesAnt], ['30', '30 dias', () => [hojeISO(-29), hojeISO()]], ['ano', 'Este ano', () => [hojeISO().slice(0, 4) + '-01-01', hojeISO()]]];
    const atalhos = h('div', { class: 'abas' });
    function pintarAtalhos() {
      atalhos.replaceChildren(...ATALHOS.map(([id, t, fn]) => h('button', { type: 'button', class: f.atalho === id ? 'ativa' : '', onclick: () => { f.atalho = id; [f.de, f.ate] = fn(); de.value = f.de; ate.value = f.ate; pintarAtalhos(); carregar(); } }, t)));
    }
    const abas = h('div', { class: 'abas grandes' });
    const ABAS = [['geral', 'Visão geral'], ['vendas', 'Vendas e recebimentos'], ['despesas', 'Despesas']];
    function pintarAbas() { abas.replaceChildren(...ABAS.map(([id, t]) => h('button', { type: 'button', class: f.aba === id ? 'ativa' : '', onclick: () => { f.aba = id; pintarAbas(); desenhar(); } }, t))); }

    let dados = null;
    async function carregar() {
      corpo.replaceChildren(carregando());
      try { dados = await chamar('painel:completo', { de: f.de, ate: f.ate }); desenhar(); }
      catch (e) { corpo.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
    }

    function desenhar() {
      if (!dados) return;
      const d = dados, mes = d.periodo.agrupa === 'mes';
      const periodoTxt = `${dataBR(d.periodo.de)} a ${dataBR(d.periodo.ate)} (${d.periodo.dias} ${d.periodo.dias === 1 ? 'dia' : 'dias'})`;
      let conteudo;
      if (f.aba === 'geral') conteudo = abaGeral(d, mes);
      else if (f.aba === 'vendas') conteudo = abaVendas(d, mes);
      else conteudo = abaDespesas(d, mes);
      corpo.replaceChildren(h('p', { class: 'suave', style: 'margin-bottom:10px' }, `Período: ${periodoTxt}`), conteudo);
    }

    function abaGeral(d, mes) {
      const s = serieCompleta(d.periodo.de, d.periodo.ate, mes, d.receb.serie, d.desp.serie);
      const res = d.resultado;
      return h('div', {},
        h('div', { class: 'kpis' },
          kpi('Vendas', moeda(d.vendas.total), variacao(d.vendas.total, d.vendas.anterior.total)),
          kpi('Recebido', moeda(d.receb.recebido), variacao(d.receb.recebido, d.receb.anterior)),
          kpi('Despesas pagas', moeda(d.desp.pago), variacao(d.desp.pago, d.desp.anterior, true)),
          kpi('Saldo do período', moeda(res.caixa), 'Recebido − despesas pagas', res.caixa < 0 ? 'neg' : 'pos')),
        h('div', { class: 'kpis' },
          kpi('Lucro bruto das vendas', moeda(res.lucro_bruto), 'Vendas − custo dos produtos'),
          kpi('Despesas do negócio', moeda(res.despesas_operacionais), 'Aluguel, contas, etc. (sem compras de estoque)'),
          kpi('Resultado estimado', moeda(res.operacional), 'Lucro bruto − despesas do negócio', res.operacional < 0 ? 'neg' : 'pos'),
          kpi('Ticket médio', moeda(d.vendas.ticket), `${d.vendas.qtd} ${d.vendas.qtd === 1 ? 'venda' : 'vendas'} no período`)),
        h('div', { class: 'grade-2 larga' },
          bloco('Entradas e saídas de dinheiro', graficoColunas({ rotulos: s.rotulos, mes, series: [{ nome: 'Recebido', cor: 'c-receb', valores: s.valores[0] }, { nome: 'Despesas pagas', cor: 'c-desp', valores: s.valores[1] }] })),
          bloco('Em aberto agora', h('div', {},
            h('div', { class: 'item-lista' }, h('div', { class: 'princ' }, h('b', {}, 'A receber'), h('span', {}, `${d.receb.aberto.qtd} lançamentos`)), h('b', { class: 'pos' }, moeda(d.receb.aberto.aberto))),
            h('div', { class: 'item-lista' }, h('div', { class: 'princ' }, h('b', {}, 'A pagar'), h('span', {}, `${d.desp.aberto.qtd} lançamentos`)), h('b', { class: 'neg' }, moeda(d.desp.aberto.aberto))),
            h('div', { class: 'item-lista' }, h('div', { class: 'princ' }, h('b', {}, 'Receber vencido'), h('span', {}, 'Clientes em atraso')), h('b', { class: Number(d.receb.aberto.vencido) ? 'neg' : '' }, moeda(d.receb.aberto.vencido))),
            h('div', { class: 'item-lista' }, h('div', { class: 'princ' }, h('b', {}, 'Pagar vencido'), h('span', {}, 'Contas em atraso')), h('b', { class: Number(d.desp.aberto.vencido) ? 'neg' : '' }, moeda(d.desp.aberto.vencido)))))),
        h('div', { class: 'grade-2' },
          bloco('Mais vendidos', listaBarras(d.vendas.top_produtos.map(p => ({ rotulo: `${p.nome} · ${qtd(p.qtd)} ${p.unidade}`, valor: p.receita })), { vazioTexto: 'Nenhuma venda no período.' })),
          bloco('Para onde vai o dinheiro', listaBarras(d.desp.por_categoria.map(c => ({ rotulo: c.categoria, valor: c.total })), { cor: 'c-desp', vazioTexto: 'Nenhuma despesa paga no período.' }))));
    }

    function abaVendas(d, mes) {
      const v = d.vendas, r = d.receb;
      const sv = serieCompleta(d.periodo.de, d.periodo.ate, mes, v.serie, r.serie);
      const ROT = { dinheiro: 'Dinheiro', pix: 'Pix', cartao: 'Cartão', boleto: 'Boleto', prazo: 'A prazo', outros: 'Outros' };
      return h('div', {},
        h('div', { class: 'kpis' },
          kpi('Vendas no período', moeda(v.total), variacao(v.total, v.anterior.total)),
          kpi('Quantidade de vendas', String(v.qtd), variacao(v.qtd, v.anterior.qtd)),
          kpi('Ticket médio', moeda(v.ticket), 'Valor médio por venda'),
          kpi('Lucro bruto', moeda(v.lucro), v.total ? `Margem de ${(v.lucro / v.total * 100).toFixed(0)}%` : '')),
        h('div', { class: 'kpis' },
          kpi('Recebido no período', moeda(r.recebido), variacao(r.recebido, r.anterior)),
          kpi('A receber (em aberto)', moeda(r.aberto.aberto), `${r.aberto.qtd} lançamentos`),
          kpi('Vencido', moeda(r.aberto.vencido), `${r.aberto.qtd_vencido} em atraso`, Number(r.aberto.vencido) ? 'neg' : ''),
          kpi('Vence em 30 dias', moeda(r.aberto.vence30), `${moeda(r.aberto.vence7)} nos próximos 7 dias`)),
        h('div', { class: 'grade-2 larga' },
          bloco('Vendas e recebimentos', graficoColunas({ rotulos: sv.rotulos, mes, series: [{ nome: 'Vendido', cor: 'c-venda', valores: sv.valores[0] }, { nome: 'Recebido', cor: 'c-receb', valores: sv.valores[1] }] })),
          bloco('Como os clientes pagam', listaBarras(v.por_forma.map(x => ({ rotulo: `${ROT[x.forma] || x.forma} · ${x.qtd} ${x.qtd === 1 ? 'venda' : 'vendas'}`, valor: x.total })))),
        ),
        h('div', { class: 'grade-2' },
          bloco('Produtos que mais vendem', listaBarras(v.top_produtos.map(p => ({ rotulo: `${p.nome} · ${qtd(p.qtd)} ${p.unidade} · lucro ${moeda(p.lucro)}`, valor: p.receita })))),
          bloco('Melhores clientes', listaBarras(v.top_clientes.map(c => ({ rotulo: `${c.nome} · ${c.qtd} ${c.qtd === 1 ? 'compra' : 'compras'}`, valor: c.total })), { cor: 'c-receb' }))),
        h('div', { class: 'grade-2' },
          bloco('Contas a receber — por atraso', h('div', {}, faixas(r.aberto, [['A vencer (30 dias)', 'vence30'], ['Até 30 dias', 'atraso30'], ['31 a 60 dias', 'atraso60'], ['Mais de 60', 'atraso90']]),
            listaBarras(r.devedores.map(x => ({ rotulo: x.nome, valor: x.total })), { cor: 'c-aviso', vazioTexto: 'Nada a receber.' }))),
          bloco('Próximos recebimentos', listaVencimentos(r.proximos, 'receber'), h('button', { class: 'btn-link', onclick: () => ir('receber') }, 'Abrir contas a receber'))));
    }

    function abaDespesas(d, mes) {
      const p = d.desp;
      const sd = serieCompleta(d.periodo.de, d.periodo.ate, mes, p.serie);
      return h('div', {},
        h('div', { class: 'kpis' },
          kpi('Despesas pagas', moeda(p.pago), variacao(p.pago, p.anterior, true), 'neg'),
          kpi('Compras de estoque', moeda(p.compras_total), `${p.compras_qtd} ${p.compras_qtd === 1 ? 'compra' : 'compras'} no período`),
          kpi('Despesas do negócio', moeda(p.operacionais), 'Sem compras de estoque'),
          kpi('Ainda vence no período', moeda(p.vencendo_periodo), 'Contas em aberto com vencimento no período')),
        h('div', { class: 'kpis' },
          kpi('A pagar (em aberto)', moeda(p.aberto.aberto), `${p.aberto.qtd} lançamentos`),
          kpi('Vencido', moeda(p.aberto.vencido), `${p.aberto.qtd_vencido} em atraso`, Number(p.aberto.vencido) ? 'neg' : ''),
          kpi('Vence em 7 dias', moeda(p.aberto.vence7)),
          kpi('Vence em 30 dias', moeda(p.aberto.vence30))),
        h('div', { class: 'grade-2 larga' },
          bloco('Despesas pagas ao longo do período', graficoColunas({ rotulos: sd.rotulos, mes, series: [{ nome: 'Despesas pagas', cor: 'c-desp', valores: sd.valores[0] }] })),
          bloco('Despesas por categoria', listaBarras(p.por_categoria.map(c => ({ rotulo: `${c.categoria} · ${c.qtd}`, valor: c.total })), { cor: 'c-desp', vazioTexto: 'Nenhuma despesa paga no período.' }))),
        h('div', { class: 'grade-2' },
          bloco('Maiores fornecedores (compras)', listaBarras(p.fornecedores.map(x => ({ rotulo: `${x.nome} · ${x.qtd} ${x.qtd === 1 ? 'compra' : 'compras'}`, valor: x.total })), { cor: 'c-aviso', vazioTexto: 'Nenhuma compra no período.' })),
          bloco('Próximos pagamentos', h('div', {}, faixas(p.aberto, [['A vencer (30 dias)', 'vence30'], ['Até 30 dias de atraso', 'atraso30'], ['31 a 60 dias', 'atraso60'], ['Mais de 60', 'atraso90']]), listaVencimentos(p.proximos, 'pagar')),
            h('button', { class: 'btn-link', onclick: () => ir('pagar') }, 'Abrir contas a pagar'))));
    }

    pintarAtalhos(); pintarAbas();
    raiz.append(
      cabecalho('Dashboard', 'Como o seu negócio está indo: vendas, dinheiro que entra e despesas.'),
      h('div', { class: 'periodo' }, atalhos, campo('De', de), campo('Até', ate)),
      h('div', { style: 'margin-bottom:14px' }, abas), corpo);
    await carregar();
  }
};
