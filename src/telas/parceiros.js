async function abrirCadastroParceiro(tipo, p) {
  const cli = tipo === 'cliente';
  const n = { novo: cli ? 'Novo cliente' : 'Novo fornecedor' };
    const novo = !p;
    p = p || { ativo: 1 };
    const c = {
      nome: entrada('text', { value: p.nome || '', required: true, maxlength: 150 }),
      documento: entrada('text', { value: p.documento || '', maxlength: 20, placeholder: 'CPF ou CNPJ' }),
      telefone: entrada('text', { value: p.telefone || '', maxlength: 30 }),
      email: entrada('email', { value: p.email || '', maxlength: 120 }),
      endereco: entrada('text', { value: p.endereco || '', maxlength: 200 }),
      cidade: entrada('text', { value: p.cidade || '', maxlength: 80 }),
      uf: entrada('text', { value: p.uf || '', maxlength: 2, style: 'text-transform:uppercase' }),
      obs: h('textarea', { maxlength: 500 }, p.obs || '')
    };
    const ativo = entrada('checkbox'); ativo.checked = !!p.ativo;
    const ok = await modal({
      titulo: novo ? n.novo : `Editar ${p.nome}`, largo: true, salvar: novo ? 'Cadastrar' : 'Salvar',
      corpo: h('div', { class: 'modal-corpo', style: 'padding:0' },
        campo('Nome / Razão social', c.nome),
        h('div', { class: 'linha-campos dois' }, campo('CPF / CNPJ', c.documento), campo('Telefone', c.telefone)),
        campo('E-mail', c.email), campo('Endereço', c.endereco),
        h('div', { class: 'linha-campos', style: 'grid-template-columns: 3fr 1fr' }, campo('Cidade', c.cidade), campo('UF', c.uf)),
        campo('Observações', c.obs),
        novo ? null : h('label', { class: 'marcar' }, ativo, 'Cadastro ativo')),
      aoSalvar: () => chamar('parceiros:salvar', { id: p.id, tipo, ativo: novo ? 1 : ativo.checked ? 1 : 0, ...Object.fromEntries(Object.entries(c).map(([k, el]) => [k, el.value])) })
    });
    return ok;
}

// Clientes e fornecedores usam a mesma tela
function criarTelaParceiros(tipo) {
  const cli = tipo === 'cliente';
  const n = cli ? { titulo: 'Clientes', um: 'cliente', novo: 'Novo cliente', mov: 'Total comprado', aberto: 'A receber' }
                : { titulo: 'Fornecedores', um: 'fornecedor', novo: 'Novo fornecedor', mov: 'Total fornecido', aberto: 'A pagar' };
  return {
    titulo: n.titulo,
    async montar(raiz, params) {
      const f = { busca: '', inativos: false };
      const lista = h('div', { class: 'lista-flex' }, carregando());
      const busca = entrada('search', { placeholder: 'Nome, documento ou telefone', oninput: debounce(e => { f.busca = e.target.value; carregar(); }) });
      const inativos = entrada('checkbox', { onchange: e => { f.inativos = e.target.checked; carregar(); } });

      async function carregar() {
        try {
          const linhas = await chamar('parceiros:listar', { tipo, busca: f.busca, apenasAtivos: !f.inativos });
          lista.replaceChildren(
            tabela({
              linhas, vazioTitulo: `Nenhum ${n.um} encontrado`, vazioTexto: f.busca ? 'Ajuste a busca.' : `Use "${n.novo}" para cadastrar.`,
              classeLinha: p => p.ativo ? '' : 'cancelada',
              colunas: [
                { t: 'Nome', f: p => h('div', {}, h('b', {}, p.nome), p.email ? h('div', { class: 'suave' }, p.email) : null) },
                { t: 'Documento', f: p => p.documento || '—' },
                { t: 'Telefone', f: p => p.telefone || '—' },
                { t: 'Cidade', f: p => [p.cidade, p.uf].filter(Boolean).join(' / ') || '—' },
                { t: n.mov, dir: true, k: 'total_movimentado', fmt: 'moeda' },
                { t: n.aberto, dir: true, f: p => Number(p.em_aberto) ? h('b', { class: cli ? 'pos' : 'neg' }, moeda(p.em_aberto)) : '—' },
                { t: '', cls: 'acoes', f: p => h('span', {},
                  h('button', { class: 'btn sec mini', onclick: () => historico(p) }, 'Histórico'),
                  h('button', { class: 'btn sec mini', onclick: () => editar(p) }, 'Editar')) }
              ]
            }),
            h('p', { class: 'rodape-lista' }, `${linhas.length} ${linhas.length === 1 ? 'cadastro' : 'cadastros'}`));
        } catch (e) { lista.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
      }

      async function editar(p) {
        const ok = await abrirCadastroParceiro(tipo, p);
        if (ok) { toast('Cadastro salvo.', 'ok'); carregar(); }
      }

      async function historico(p) {
        const d = await chamar('parceiros:historico', { id: p.id });
        const extra = ehAdmin() ? h('button', { type: 'button', class: 'btn sec', onclick: async () => {
          const ok = await confirmar(`Excluir ${p.nome}?`, { titulo: 'Excluir cadastro', ok: 'Excluir', perigo: true, detalhe: 'Só é possível excluir cadastros sem movimentações. Caso contrário, desative-o.' });
          if (ok) await rodar(null, async () => { await chamar('parceiros:excluir', { id: p.id }); toast('Cadastro excluído.', 'ok'); document.querySelector('dialog.modal')?.close(); carregar(); });
        } }, 'Excluir cadastro') : null;
        await modal({
          titulo: p.nome, subtitulo: [p.documento, p.telefone].filter(Boolean).join(' · ') || null, largo: true, salvar: null, cancelar: 'Fechar', extra,
          corpo: h('div', { class: 'modal-corpo', style: 'padding:0' },
            h('h3', {}, cli ? 'Últimas vendas' : 'Últimas compras'),
            tabela({ linhas: d.docs, vazioTitulo: 'Sem movimentações', colunas: [
              { t: 'Nº', f: l => '#' + l.id }, { t: 'Data', f: l => dataHora(l.criado_em) }, { t: 'Pagamento', f: l => ROTULO_FORMA[l.forma] || l.forma },
              { t: 'Total', dir: true, k: 'total', fmt: 'moeda' }, { t: 'Situação', f: l => l.status === 'ativa' ? chip('Ativa', 'ok') : chip('Cancelada', 'perigo') }] }),
            h('h3', {}, cli ? 'Contas a receber em aberto' : 'Contas a pagar em aberto'),
            tabela({ linhas: d.abertos, vazioTitulo: 'Nada em aberto', colunas: [
              { t: 'Descrição', k: 'descricao' }, { t: 'Vencimento', f: l => dataBR(l.vencimento) }, { t: 'Valor', dir: true, k: 'valor', fmt: 'moeda' }] }))
        });
      }

      raiz.append(
        cabecalho(n.titulo, cli ? 'Quem compra de você, com total comprado e valores em aberto.' : 'Quem fornece matéria-prima e produtos, com total fornecido e contas em aberto.',
          h('button', { class: 'btn', onclick: () => editar(null) }, '+ ' + n.novo)),
        h('div', { class: 'filtros' }, h('label', { class: 'campo busca' }, h('span', { class: 'rot' }, 'Buscar'), busca), h('label', { class: 'marcar' }, inativos, 'Mostrar inativos')),
        lista);
      raiz.refrescar = carregar;
      await carregar();
      if (params && params.novo) editar(null);
    }
  };
}
Telas.clientes = criarTelaParceiros('cliente');
Telas.fornecedores = criarTelaParceiros('fornecedor');
