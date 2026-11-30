Telas.producao = {
  titulo: 'Produzir',
  async montar(raiz) {
    const f = { de: inicioMesISO(), ate: hojeISO() };
    let todos = await chamar('produtos:listar', { apenasAtivos: true, tipo: 'produto_acabado' });
    const lista = h('div', { class: 'lista-flex' }, carregando());

    // ---- formulário + simulação
    const sel = seletorProduto(todos);
    const q = entrada('number', { step: 'any', min: '0', placeholder: '0' });
    const obs = entrada('text', { maxlength: 250, placeholder: 'Lote, turno, observação (opcional)' });
    const sim = h('div', {});
    const btn = h('button', { class: 'btn', type: 'submit', disabled: true }, 'Registrar produção');
    let ultima = null;

    const simular = debounce(async () => {
      const p = sel.produto(), n = numero(q.value);
      btn.disabled = true; ultima = null;
      if (!p) { sim.replaceChildren(h('p', { class: 'suave' }, todos.length ? 'Escolha o produto e a quantidade para ver o que será usado.' : 'Cadastre um produto e a receita dele para começar.')); return; }
      if (!(n > 0)) { sim.replaceChildren(h('p', { class: 'suave' }, 'Informe a quantidade a produzir.')); return; }
      try {
        const r = await chamar('producao:simular', { produto_id: p.id, quantidade: n });
        if (!r.itens.length) {
          sim.replaceChildren(h('div', { class: 'aviso-box' }, `"${p.nome}" ainda não tem receita. `, h('button', { type: 'button', class: 'btn-link', onclick: () => ir('produtos', { ficha: p.id }) }, 'Cadastrar a receita')));
          return;
        }
        ultima = r;
        btn.disabled = !r.possivel;
        sim.replaceChildren(
          tabela({ linhas: r.itens, colunas: [
            { t: 'Material', k: 'nome' },
            { t: 'Necessário', dir: true, f: i => `${qtd(i.necessario)} ${i.unidade}` },
            { t: 'Em estoque', dir: true, f: i => `${qtd(i.disponivel)} ${i.unidade}` },
            { t: 'Custo', dir: true, f: i => moeda(i.custo) },
            { t: '', f: i => i.ok ? chip('Disponível', 'ok') : chip(`Faltam ${qtd(i.necessario - i.disponivel)} ${i.unidade}`, 'perigo') }] }),
          h('div', { class: 'totais' }, h('span', { class: 'suave' }, `Custo por ${p.unidade}: ${moeda4(r.custo_total / n)}`), h('span', { class: 'grande' }, moeda(r.custo_total))),
          r.possivel ? null : h('div', { class: 'erro-box' }, 'Faltam materiais no estoque. Registre uma compra ou reduza a quantidade.'));
      } catch (e) { sim.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
    }, 200);
    sel.input.addEventListener('input', simular); q.addEventListener('input', simular);

    const form = h('form', { class: 'painel secao', style: 'margin-bottom:20px', onsubmit: async e => {
      e.preventDefault();
      const p = sel.produto();
      if (!p) return toast('Escolha um produto da lista.', 'erro');
      await rodar(btn, async () => {
        const r = await chamar('producao:executar', { produto_id: p.id, quantidade: numero(q.value), obs: obs.value });
        toast(`Produção #${r.id} registrada. Custo total ${moeda(r.custo_total)}.`, 'ok');
        q.value = ''; obs.value = ''; sel.input.value = ''; simular(); carregar();
      });
    } },
      h('h2', {}, 'O que você vai produzir?'),
      h('div', { class: 'linha-campos', style: 'grid-template-columns: 2fr 1fr 2fr' }, campo('Produto', sel.el), campo('Quantidade', q), campo('Observação', obs)),
      sim, h('div', { style: 'display:flex;justify-content:flex-end' }, btn));
    simular();

    // ---- histórico
    const de = entrada('date', { value: f.de, onchange: e => { f.de = e.target.value; carregar(); } });
    const ate = entrada('date', { value: f.ate, onchange: e => { f.ate = e.target.value; carregar(); } });

    async function carregar() {
      try {
        const linhas = await chamar('producao:listar', f);
        lista.replaceChildren(tabela({
          linhas, vazioTitulo: 'Nenhuma produção no período', vazioTexto: 'As produções registradas aparecem aqui.',
          classeLinha: o => o.status === 'cancelada' ? 'cancelada' : '',
          colunas: [
            { t: 'Ordem', f: o => '#' + o.id },
            { t: 'Data', f: o => dataHora(o.criado_em), cls: 'nowrap' },
            { t: 'Produto', f: o => h('div', {}, h('b', {}, o.produto), h('div', { class: 'suave' }, o.codigo)) },
            { t: 'Quantidade', dir: true, f: o => `${qtd(o.quantidade)} ${o.unidade}` },
            { t: 'Custo total', dir: true, k: 'custo_total', fmt: 'moeda' },
            { t: 'Custo unit.', dir: true, f: o => moeda4(Number(o.custo_total) / Number(o.quantidade)) },
            { t: 'Situação', f: o => o.status === 'cancelada' ? chip('Cancelada', 'perigo') : chip('Concluída', 'ok') },
            { t: 'Registrado por', f: o => o.usuario_nome || '—' },
            { t: '', cls: 'acoes', f: o => ehAdmin() && o.status !== 'cancelada' ? h('button', { class: 'btn sec mini', onclick: async () => {
              const ok = await confirmar(`Cancelar a produção #${o.id}?`, { titulo: 'Cancelar produção', ok: 'Cancelar produção', perigo: true,
                detalhe: 'Os materiais voltam ao estoque e o produto sai. Se ele já foi vendido, o cancelamento é bloqueado.' });
              if (ok) await rodar(null, async () => { await chamar('producao:cancelar', { id: o.id }); toast('Produção cancelada.', 'ok'); carregar(); });
            } }, 'Cancelar') : null }
          ]
        }));
      } catch (e) { lista.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
    }

    raiz.append(
      cabecalho('Produzir', 'Escolha o que vai fazer: o sistema desconta os materiais e soma o produto pronto no estoque.'),
      form,
      h('h2', { style: 'font-size:15px;margin-bottom:10px' }, 'Histórico'),
      h('div', { class: 'filtros' }, campo('De', de), campo('Até', ate)),
      lista);
    raiz.refrescar = async () => { todos = await chamar('produtos:listar', { apenasAtivos: true, tipo: 'produto_acabado' }); sel.atualizar(todos); simular(); await carregar(); };
    await carregar();
  }
};
