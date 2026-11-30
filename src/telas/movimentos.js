// Escolha de um único produto (campo com busca por código ou nome)
let _uidSel = 0;
function seletorProduto(produtos, inicial) {
  let mapa = new Map(produtos.map(p => [rotuloProduto(p), p]));
  const id = 'dlsel' + (++_uidSel);
  const input = entrada('text', { list: id, placeholder: 'Digite o código ou nome do produto', autocomplete: 'off', required: true });
  if (inicial) input.value = rotuloProduto(inicial);
  const dl = h('datalist', { id }, produtos.map(p => h('option', { value: rotuloProduto(p) })));
  const el = h('div', {}, dl, input);
  const achar = () => {
    const t = input.value.trim().toLowerCase();
    return mapa.get(input.value) || [...mapa.values()].find(p => String(p.codigo).toLowerCase() === t) || null;
  };
  return { el, input, produto: achar,
    // troca a lista de produtos (quando voltamos para a tela depois de cadastrar algo)
    atualizar(novos) { mapa = new Map(novos.map(p => [rotuloProduto(p), p])); dl.replaceChildren(...novos.map(p => h('option', { value: rotuloProduto(p) }))); } };
}

const MODOS_AJUSTE = [
  ['entrada', 'Entrou mais (acerto)'], ['saida', 'Saiu mais (acerto)'], ['perda', 'Perda ou quebra'],
  ['uso_interno', 'Uso interno'], ['inventario', 'Contei o estoque (informar quantidade real)']
];

Telas.movimentos = {
  titulo: 'Histórico do estoque',
  async montar(raiz, params) {
    const f = { de: hojeISO(-30), ate: hojeISO(), busca: '', tipo: '', origem: '', produto: params.produto || null };
    const lista = h('div', { class: 'lista-flex' }, carregando());
    const filtroProduto = h('div', {});

    const de = entrada('date', { value: f.de, onchange: e => { f.de = e.target.value; carregar(); } });
    const ate = entrada('date', { value: f.ate, onchange: e => { f.ate = e.target.value; carregar(); } });
    const busca = entrada('search', { placeholder: 'Produto ou código', oninput: debounce(e => { f.busca = e.target.value; carregar(); }) });
    const tipo = seletor([['', 'Todas'], ['entrada', 'Entradas'], ['saida', 'Saídas']], '', { onchange: e => { f.tipo = e.target.value; carregar(); } });
    const origem = seletor([['', 'Todas as origens'], ...Object.entries(ROTULO_ORIGEM)], '', { onchange: e => { f.origem = e.target.value; carregar(); } });

    function pintarFiltroProduto() {
      filtroProduto.replaceChildren(f.produto ? h('div', { class: 'chip ok' }, `Produto: ${f.produto.nome} `,
        h('button', { class: 'btn-link', style: 'margin-left:6px', onclick: () => { f.produto = null; pintarFiltroProduto(); carregar(); } }, 'limpar')) : '');
    }

    async function carregar() {
      try {
        const linhas = await chamar('movs:listar', { de: f.de, ate: f.ate, busca: f.busca, tipo: f.tipo, origem: f.origem, produto_id: f.produto ? f.produto.id : null });
        lista.replaceChildren(
          tabela({
            linhas, vazioTitulo: 'Nenhuma movimentação no período', vazioTexto: 'Compras, vendas, produções e ajustes aparecem aqui.',
            classeLinha: m => 'mov-' + m.tipo,
            colunas: [
              { t: 'Data', f: m => dataHora(m.criado_em), cls: 'nowrap' },
              { t: 'Produto', f: m => h('div', {}, h('b', {}, m.produto), h('div', { class: 'suave' }, m.codigo)) },
              { t: 'Origem', f: m => h('span', {}, ROTULO_ORIGEM[m.origem] || m.origem, m.doc_id ? h('span', { class: 'suave' }, ` #${m.doc_id}`) : null, m.estornada ? ' ' : null, m.estornada ? chip('Estornada') : null) },
              { t: 'Quantidade', dir: true, f: m => h('b', { class: m.tipo === 'entrada' ? 'pos' : 'neg', style: 'white-space:nowrap' }, `${m.tipo === 'entrada' ? '+' : '−'}${qtd(m.quantidade)} ${m.unidade}`) },
              { t: 'Saldo após', dir: true, f: m => `${qtd(m.saldo_apos)} ${m.unidade}` },
              { t: 'Custo unit.', dir: true, k: 'custo_unit', fmt: 'moeda4' },
              { t: 'Usuário', f: m => m.usuario || '—' },
              { t: 'Obs.', f: m => h('span', { class: 'suave' }, m.obs || '') }
            ]
          }),
          h('p', { class: 'rodape-lista' }, `${linhas.length} ${linhas.length === 1 ? 'movimentação' : 'movimentações'}${linhas.length >= 1000 ? ' (mostrando as 1.000 mais recentes — refine o período)' : ''}`));
      } catch (e) { lista.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
    }

    async function ajuste() {
      const produtos = ordenarProdutos(await chamar('produtos:listar', { apenasAtivos: true }));
      const sel = seletorProduto(produtos, f.produto && produtos.find(p => p.id === f.produto.id));
      const modo = seletor(MODOS_AJUSTE, 'entrada');
      const q = entrada('number', { step: 'any', min: '0', required: true });
      const custo = entrada('number', { step: 'any', min: '0', placeholder: 'Opcional' });
      const obs = entrada('text', { maxlength: 250, placeholder: 'Motivo (recomendado)' });
      const dica = h('small', { class: 'suave' });
      const campoCusto = campo('Custo unitário (R$)', custo, 'Se informado, entra no custo médio');
      const rotQtd = h('span', { class: 'rot' }, 'Quantidade');
      const atualizar = () => {
        const p = sel.produto();
        campoCusto.hidden = modo.value !== 'entrada';
        rotQtd.textContent = modo.value === 'inventario' ? 'Quantidade que você contou' : 'Quantidade';
        dica.textContent = p ? `Saldo atual: ${qtd(p.estoque)} ${p.unidade}` : '';
      };
      modo.addEventListener('change', atualizar); sel.input.addEventListener('input', atualizar);
      const ok = await modal({
        titulo: 'Corrigir estoque', subtitulo: 'Use para acertar a quantidade, registrar perdas ou contar o estoque. Compras, vendas e produção já atualizam o estoque sozinhas.',
        corpo: h('div', { class: 'modal-corpo', style: 'padding:0' }, campo('Produto', sel.el, null), dica, campo('Tipo de lançamento', modo),
          h('label', { class: 'campo' }, rotQtd, q), campoCusto, campo('Observação', obs)),
        salvar: 'Salvar',
        aoSalvar: async () => {
          const p = sel.produto();
          if (!p) throw new Error('Escolha um produto da lista.');
          const m = modo.value;
          const r = await chamar('movs:ajuste', { produto_id: p.id, origem: ['entrada', 'saida'].includes(m) ? 'ajuste' : m, tipo: m === 'saida' ? 'saida' : 'entrada',
            quantidade: numero(q.value), custo_unit: custo.value, obs: obs.value });
          if (!r.alterou) toast('O saldo contado é igual ao saldo do sistema. Nada foi alterado.');
        }
      });
      if (ok) { toast('Estoque corrigido.', 'ok'); carregar(); }
    }

    pintarFiltroProduto();
    raiz.append(
      cabecalho('Histórico do estoque', 'Tudo o que entrou e saiu, com o saldo de cada produto.',
        h('button', { class: 'btn', onclick: () => rodar(null, ajuste) }, 'Corrigir estoque')),
      h('div', { class: 'filtros' }, campo('De', de), campo('Até', ate), campo('Movimento', tipo), campo('Origem', origem), h('label', { class: 'campo busca' }, h('span', { class: 'rot' }, 'Buscar'), busca), filtroProduto),
      lista);
    raiz.refrescar = carregar;
    await carregar();
  }
};
