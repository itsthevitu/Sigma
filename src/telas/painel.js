Telas.painel = {
  titulo: 'Início',
  cache: false,
  async montar(raiz) {
    const [d, entregas] = await Promise.all([chamar('painel:resumo'), chamar('vendas:entregas')]);
    const diaSemana = new Date(d.hoje + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
    const val = t => (d.valor_estoque.find(x => x.tipo === t) || { valor: 0 }).valor;
    const rec = d.receber, pag = d.pagar;

    const livro = h('div', { class: 'livro' },
      h('div', {}, h('div', { class: 'rot' }, 'Vendas no mês'), h('div', { class: 'val' }, moeda(d.vendas_mes)), h('div', { class: 'det' }, `${d.qtd_vendas_mes} ${d.qtd_vendas_mes === 1 ? 'venda' : 'vendas'}`)),
      h('div', {}, h('div', { class: 'rot' }, 'A receber'), h('div', { class: 'val' }, moeda(rec.aberto)),
        h('div', { class: 'det ' + (Number(rec.vencido) ? 'neg' : '') }, Number(rec.vencido) ? `${moeda(rec.vencido)} vencido` : 'Nada vencido')),
      h('div', {}, h('div', { class: 'rot' }, 'A pagar'), h('div', { class: 'val' }, moeda(pag.aberto)),
        h('div', { class: 'det ' + (Number(pag.vencido) ? 'neg' : '') }, Number(pag.vencido) ? `${moeda(pag.vencido)} vencido` : 'Nada vencido')),
      h('div', {}, h('div', { class: 'rot' }, 'Caixa no mês'), h('div', { class: 'val ' + (d.caixa_mes < 0 ? 'neg' : '') }, moeda(d.caixa_mes)), h('div', { class: 'det' }, `Saldo acumulado ${moeda(d.caixa_total)}`)),
      h('div', {}, h('div', { class: 'rot' }, 'Estoque valorizado'), h('div', { class: 'val' }, moeda(Number(val('materia_prima')) + Number(val('produto_acabado')))),
        h('div', { class: 'det' }, `Matéria-prima ${moeda(val('materia_prima'))}`)));

    // estoque abaixo do mínimo
    const baixo = h('section', { class: 'bloco' },
      h('header', {}, h('h2', {}, 'Estoque abaixo do mínimo'), h('button', { class: 'btn-link', onclick: () => ir('produtos', { baixo: true }) }, 'Ver todos')),
      h('div', { class: 'rolagem' }, d.baixo.length ? d.baixo.map(p => {
        const pct = Math.max(0, Math.min(100, Number(p.estoque) / Number(p.estoque_minimo) * 100));
        return h('div', { class: 'item-lista' },
          h('div', { class: 'princ' }, h('b', {}, p.nome), h('span', {}, `${p.codigo} · ${ROTULO_TIPO_PROD[p.tipo]}`)),
          h('div', { class: 'nivel' + (Number(p.estoque) <= 0 ? ' zero' : ''), title: `${Math.round(pct)}% do mínimo` }, h('i', { style: `width:${pct}%` })),
          h('div', { class: 'dir nowrap' }, h('b', {}, `${qtd(p.estoque)} ${p.unidade}`), h('div', { class: 'suave' }, `mín. ${qtd(p.estoque_minimo)}`)));
      }) : vazio('Estoque em dia', 'Nenhum produto ativo abaixo do mínimo.')));

    // contas dos próximos 7 dias
    const contas = h('section', { class: 'bloco' },
      h('header', {}, h('h2', {}, 'Contas vencidas e dos próximos 7 dias'), h('button', { class: 'btn-link', onclick: () => ir('receber') }, 'Financeiro')),
      h('div', { class: 'rolagem' }, d.proximos.length ? d.proximos.map(l => h('div', { class: 'item-lista' },
        h('div', { class: 'princ' }, h('b', {}, l.descricao), h('span', {}, `${l.tipo === 'receber' ? 'Receber' : 'Pagar'}${l.parceiro ? ' · ' + l.parceiro : ''}`)),
        h('div', { class: 'dir nowrap' }, h('b', { class: l.tipo === 'receber' ? 'pos' : 'neg' }, moeda(l.valor)),
          h('div', {}, Number(l.vencido) ? chip('Vencido ' + dataBR(l.vencimento), 'perigo') : h('span', { class: 'suave' }, dataBR(l.vencimento)))))) : vazio('Sem vencimentos próximos', '')));

    // vendas dos últimos 7 dias
    const mapa = new Map(d.vendas7.map(v => [String(v.dia).slice(0, 10), Number(v.total)]));
    const dias = Array.from({ length: 7 }, (_, i) => { const dt = new Date(d.hoje + 'T12:00:00'); dt.setDate(dt.getDate() - (6 - i)); return dt; });
    const valores = dias.map(dt => mapa.get(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`) || 0);
    const max = Math.max(...valores, 1);
    const grafico = h('section', { class: 'bloco' },
      h('header', {}, h('h2', {}, 'Vendas nos últimos 7 dias'), h('span', { class: 'suave', style: 'margin-left:auto' }, moeda(valores.reduce((a, b) => a + b, 0)))),
      h('div', { class: 'barras' }, dias.map((dt, i) => h('div', { class: 'b', title: moeda(valores[i]) },
        valores[i] ? h('em', {}, moedaCurta(valores[i])) : null,
        h('i', { style: `height:${Math.max(2, valores[i] / max * 70)}px` }),
        h('span', {}, dt.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''))))));

    const ultimas = h('section', { class: 'bloco' },
      h('header', {}, h('h2', {}, 'Últimas movimentações'), h('button', { class: 'btn-link', onclick: () => ir('movimentos') }, 'Ver histórico')),
      h('div', { class: 'rolagem' }, d.ultimas.length ? d.ultimas.map(m => h('div', { class: 'item-lista' },
        h('div', { class: 'princ' }, h('b', {}, m.produto), h('span', {}, `${ROTULO_ORIGEM[m.origem] || m.origem} · ${dataHora(m.criado_em)}`)),
        h('b', { class: 'nowrap ' + (m.tipo === 'entrada' ? 'pos' : 'neg') }, `${m.tipo === 'entrada' ? '+' : '−'}${qtd(m.quantidade)} ${m.unidade}`))) : vazio('Sem movimentações ainda', 'Cadastre produtos e registre uma compra para começar.')));

    // entregas a fazer: vendas com data de entrega ainda não entregues
    const hojeS = hojeISO();
    const blocoEntregas = h('section', { class: 'bloco' },
      h('header', {}, h('h2', {}, 'Entregas a fazer'), h('button', { class: 'btn-link', onclick: () => ir('vendas', { lista: true }) }, 'Ver vendas')),
      h('div', { class: 'rolagem' }, entregas.length ? entregas.map(e => {
        const dia = String(e.entrega).slice(0, 10);
        return h('div', { class: 'item-lista', style: 'align-items:flex-start' },
          h('div', { class: 'princ' }, h('b', {}, `${e.cliente || 'Consumidor'} · venda #${e.id}`),
            h('span', { style: 'display:block;white-space:normal' }, e.itens.map(i => `${qtd(i.quantidade)} ${i.unidade} ${i.nome}`).join(', ')),
            e.obs ? h('span', { style: 'display:block;white-space:normal' }, e.obs) : null),
          h('div', { style: 'display:grid;gap:4px;justify-items:end' },
            dia < hojeS ? chip('Atrasada · ' + dataBR(dia), 'perigo') : dia === hojeS ? chip('Hoje', 'aviso') : chip(dataBR(dia), ''),
            e.a_receber > 0 ? chip('A receber ' + moeda(e.a_receber), 'aviso') : chip('Pago', 'ok'),
            h('button', { class: 'btn sec mini', onclick: () => rodar(null, async () => { await chamar('vendas:entregar', { id: e.id }); toast('Entrega marcada como feita.', 'ok'); ir('painel'); }) }, 'Entregue')));
      }) : vazio('Nenhuma entrega pendente', 'Vendas com data de entrega aparecem aqui.')));

    const atalho = (ico, titulo, dica, acao, destaque) => h('button', { type: 'button', class: 'atalho' + (destaque ? ' destaque' : ''), onclick: acao },
      icone(ico), h('b', {}, titulo), h('span', {}, dica));
    const atalhos = h('div', { class: 'atalhos' },
      atalho('venda', 'Vender', 'Registrar uma venda', () => ir('vendas'), true),
      atalho('entrada', 'Comprar', 'Dar entrada em material ou produto', () => ir('compras', { novo: true })),
      usaProducao() ? atalho('fabrica', 'Produzir', 'Fazer produto com a receita', () => ir('producao')) : atalho('dashboard', 'Dashboard', 'Ver como o negócio está indo', () => ir('dashboard')),
      atalho('caixa', 'Novo produto', 'Cadastrar item no estoque', () => ir('produtos', { novo: true })),
      atalho('pessoas', 'Novo cliente', 'Cadastrar quem compra', () => ir('clientes', { novo: true })));

    // primeiros passos: aparece só enquanto o sistema está vazio
    const passos = usaProducao() ? [
      ['Cadastre suas matérias-primas', 'Ex.: farinha, tecido, embalagens. Escolha o tipo "Matéria-prima".', d.total_produtos > 0, () => ir('produtos', { novo: true })],
      ['Cadastre o que você vende e a receita', 'No cadastro do produto, informe a matéria-prima e a quantidade gasta em 1 unidade.', d.ultimas.length > 0 || d.total_compras > 0, () => ir('produtos', { novo: true })],
      ['Registre uma compra', 'O material entra no estoque e a conta a pagar é criada.', d.total_compras > 0, () => ir('compras', { novo: true })],
      ['Faça uma produção', 'O sistema desconta os materiais e soma o produto pronto.', d.ultimas.some(m => m.origem === 'producao_entrada'), () => ir('producao')],
      ['Registre sua primeira venda', 'O estoque baixa e o dinheiro entra no caixa.', d.total_vendas > 0, () => ir('vendas')]
    ] : [
      ['Cadastre seus produtos', 'Informe preço, custo e quanto você já tem em estoque.', d.total_produtos > 0, () => ir('produtos', { novo: true })],
      ['Registre uma compra de mercadoria', 'O estoque aumenta e o custo médio é calculado sozinho.', d.total_compras > 0, () => ir('compras', { novo: true })],
      ['Registre sua primeira venda', 'O estoque baixa e o dinheiro entra no caixa.', d.total_vendas > 0, () => ir('vendas')]
    ];
    const comeco = d.total_vendas === 0 ? h('div', { class: 'painel faixa-passos' }, h('span', { class: 'tit' }, 'Primeiros passos:'),
      passos.map(([t, dica, feito, acao], i) => h('button', { type: 'button', class: 'p' + (feito ? ' feito' : ''), title: dica, onclick: acao },
        h('span', { class: 'passo' + (feito ? ' feito' : '') }, feito ? '✓' : String(i + 1)), t))) : null;

    const cabecInicio = cabecalho(`Olá, ${(Estado.usuario.nome || '').split(' ')[0]}!`, diaSemana.charAt(0).toUpperCase() + diaSemana.slice(1));
    const logoInicio = logoEmpresa('inicio', 46);
    if (logoInicio) cabecInicio.prepend(h('div', { class: 'logo-inicio' }, logoInicio));
    raiz.append(
      cabecInicio,
      h('h2', { class: 'titulo-secao' }, 'O que você quer fazer?'), atalhos, comeco, livro,
      h('div', { class: 'grade-painel' }, h('div', { class: 'coluna' }, baixo, contas), h('div', { class: 'coluna', style: 'grid-template-rows:minmax(0,1fr)' }, blocoEntregas), h('div', { class: 'coluna' }, grafico, ultimas)));
  }
};
