// Vendas: abre direto no formulário completo; um botão leva à lista de vendas (e de lá se volta ao formulário).
Telas.vendas = {
  titulo: 'Vendas',
  async montar(raiz, params) {
    const lista = criarTelaDocumento('venda');
    const corpo = h('div', { class: 'tela', style: 'flex:1;min-height:0' });
    let visao = params.lista ? 'lista' : 'nova';
    let ultima = null, form = null, listaTela = null;

    async function pintar() {
      const conteudo = h('div', { class: 'tela', style: 'flex:1;min-height:0' });
      form = null; listaTela = null;
      try {
        if (visao === 'lista') { await lista.montar(conteudo, {}, { aoNovo: () => { visao = 'nova'; pintar(); } }); listaTela = conteudo; }
        else form = await formularioVenda(conteudo, { ultima, aoLista: () => { visao = 'lista'; pintar(); }, aoRegistrar: r => { ultima = r; pintar(); } });
      } catch (e) { conteudo.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
      corpo.replaceChildren(conteudo);
      animar(conteudo);
    }
    raiz.append(corpo);
    // ao voltar para a aba: a venda em andamento continua; só a lista de produtos e clientes é renovada
    raiz.refrescar = async () => { if (form) await form.atualizar(); else if (listaTela && listaTela.refrescar) await listaTela.refrescar(); };
    await pintar();
  }
};

// ------------------------------------------------------------------ itens da venda (campo de adicionar + lista de adicionados)
function carrinhoVenda(produtosIni, aoMudar) {
  let produtos = produtosIni;
  const itens = []; // { produto, qtd, preco, ref }
  const dl = h('datalist', { id: 'dlcart' + (++_uid) });
  const norm = t => String(t || '').trim().toLowerCase();
  let atual = null;

  const inpProd = entrada('text', { list: dl.id, placeholder: 'Nome, código ou código de barras', autocomplete: 'off' });
  const inpQtd = entrada('number', { step: 'any', min: '0', value: 1 });
  const inpPreco = entrada('number', { step: 'any', min: '0', placeholder: '0,00' });
  const info = h('small', { class: 'suave' });
  const lista = h('div', { class: 'cart-lista' });
  const tituloLista = h('b', {}, 'Adicionados');
  const totalEl = h('b', {}, moeda(0));

  const achar = (texto, parcial) => (parcial ? buscarProduto(produtos, texto, true) : produtos.find(p => rotuloProduto(p) === texto) || null);
  function pintarOpcoes() { dl.replaceChildren(...produtos.map(p => h('option', { value: rotuloProduto(p) }))); }

  function escolher(p) {
    atual = p;
    if (!p) { info.textContent = ''; return; }
    inpProd.value = rotuloProduto(p);
    inpPreco.value = Number(p.preco_venda) || '';
    info.textContent = `Em estoque: ${qtd(p.estoque)} ${p.unidade}`;
    info.className = Number(p.estoque) <= 0 ? 'neg' : 'suave';
  }

  function adicionar() {
    const p = atual || achar(inpProd.value, true);
    if (!p) return toast('Escolha um produto da lista (ou digite o código).', 'erro');
    const q = numero(inpQtd.value);
    if (!(q > 0)) return toast('Informe a quantidade.', 'erro');
    const existente = itens.find(i => i.produto.id === p.id);
    if (existente) existente.qtd = +(existente.qtd + q).toFixed(3);
    else itens.push({ produto: p, qtd: q, preco: inpPreco.value === '' ? Number(p.preco_venda) || 0 : numero(inpPreco.value) });
    atual = null; inpProd.value = ''; inpQtd.value = 1; inpPreco.value = ''; info.textContent = '';
    pintarLista(); aoMudar(); inpProd.focus();
  }

  function recalcLinha(i) {
    i.ref.sub.textContent = moeda(i.qtd * i.preco);
    const falta = i.qtd > Number(i.produto.estoque);
    i.ref.est.textContent = falta ? `Estoque ${qtd(i.produto.estoque)} — ficará negativo` : '';
  }
  function pintarLista() {
    tituloLista.textContent = `Adicionados (${itens.length})`;
    if (!itens.length) { lista.replaceChildren(h('div', { class: 'cart-vazio' }, 'Nenhum produto adicionado ainda.', h('br'), 'Escolha um produto acima e clique em Adicionar.')); return; }
    lista.replaceChildren(h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Produto'), h('th', {}, 'Qtd.'), h('th', {}, 'Preço'), h('th', { class: 'dir' }, 'Subtotal'), h('th', {}, ''))),
      h('tbody', {}, itens.map(i => {
        const q = entrada('number', { step: 'any', min: '0', value: i.qtd, style: 'width:72px' }), pr = entrada('number', { step: 'any', min: '0', value: i.preco, style: 'width:84px' });
        i.ref = { sub: h('b', {}, ''), est: h('div', { class: 'neg', style: 'font-size:11.5px' }) };
        q.addEventListener('input', () => { i.qtd = numero(q.value); recalcLinha(i); aoMudar(); });
        pr.addEventListener('input', () => { i.preco = numero(pr.value); recalcLinha(i); aoMudar(); });
        recalcLinha(i);
        return h('tr', {}, h('td', {}, h('div', {}, h('b', {}, i.produto.nome)), h('div', { class: 'suave', style: 'font-size:11.5px' }, [i.produto.codigo, detalhesProduto(i.produto, 2)].filter(Boolean).join(' · ')), i.ref.est),
          h('td', {}, q), h('td', {}, pr), h('td', { class: 'dir nowrap' }, i.ref.sub),
          h('td', {}, h('button', { type: 'button', class: 'btn sec mini', title: 'Remover', 'aria-label': 'Remover', onclick: () => { itens.splice(itens.indexOf(i), 1); pintarLista(); aoMudar(); } }, '✕')));
      }))));
  }

  async function abrirTodos() {
    const p = await escolherProduto(produtos);
    if (p) { escolher(p); inpQtd.focus(); inpQtd.select(); }
  }

  inpProd.addEventListener('input', () => { const p = achar(inpProd.value, false); if (p) escolher(p); else { atual = null; info.textContent = ''; } });
  inpProd.addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const p = atual || achar(inpProd.value, true);
    if (!p) return toast('Produto não encontrado. Use o botão "Todos (Alt)" para ver a lista.', 'erro');
    escolher(p); inpQtd.focus(); inpQtd.select();
  });
  [inpQtd, inpPreco].forEach(el => el.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); adicionar(); } }));
  pintarOpcoes(); pintarLista();

  const el = h('div', { style: 'display:flex;flex-direction:column;gap:8px;min-height:0;flex:1' }, dl,
    h('div', { class: 'cart-add' },
      h('div', { class: 'linha1' }, inpProd, h('button', { type: 'button', class: 'btn sec', title: 'Mostrar todos os produtos cadastrados (tecla Alt)', onclick: () => rodar(null, abrirTodos) }, 'Todos (Alt)')),
      h('div', { class: 'linha2' }, campo('Quantidade', inpQtd), campo('Preço unitário (R$)', inpPreco), h('button', { type: 'button', class: 'btn', style: 'height:34px', onclick: adicionar }, '+ Adicionar')),
      info),
    h('div', { class: 'cart-tit' }, tituloLista, h('span', { class: 'suave' }, 'Total dos itens: ', totalEl)), lista);

  return {
    el, abrirTodos: () => rodar(null, abrirTodos), focar: () => inpProd.focus(),
    total: () => itens.reduce((s, i) => s + i.qtd * i.preco, 0),
    obter: () => itens.map(i => ({ produto_id: i.produto.id, quantidade: i.qtd, preco_unit: i.preco })),
    negativos: () => itens.filter(i => i.qtd > Number(i.produto.estoque)).map(i => `${i.produto.nome} (ficará com ${qtd(Number(i.produto.estoque) - i.qtd)})`),
    mostrarTotal: t => { totalEl.textContent = moeda(t); },
    atualizarProdutos(novos) { produtos = novos; pintarOpcoes(); itens.forEach(i => { const n = novos.find(p => p.id === i.produto.id); if (n) i.produto = n; }); pintarLista(); }
  };
}

// ------------------------------------------------------------------ formas de pagamento (uma ou várias)
function pagamentosVenda(aoMudar) {
  const linhas = [];
  const area = h('div', { style: 'display:grid;gap:8px' });
  const aviso = h('div', { class: 'aviso-box', hidden: true });
  const opcoesForma = Object.entries(ROTULO_FORMA).filter(([k]) => k !== 'misto');
  const opcoesAgora = FORMAS_AGORA.map(f => [f, ROTULO_FORMA[f]]);
  let total = 0;
  const botaoMais = h('button', { type: 'button', class: 'btn sec mini' }, '+ Pagar com mais de uma forma');

  function novaLinha(valorInicial) {
    const l = {
      forma: seletor(opcoesForma, 'pix'),
      valor: entrada('number', { step: 'any', min: '0', placeholder: 'Valor (R$)', value: valorInicial ?? '' }),
      futura: seletor(opcoesAgora, 'boleto'), parcelas: entrada('number', { min: '1', max: '24', step: '1', value: 1 }), venc: entrada('date', { value: hojeISO(30) }),
      temEntrada: entrada('checkbox'), entrada: entrada('number', { step: 'any', min: '0', placeholder: 'Valor da entrada' }), formaEntrada: seletor(opcoesAgora, 'pix')
    };
    l.topo = h('div', { class: 'topo' });
    l.extra = h('div', { class: 'extra' });
    l.blocoEntrada = h('div', { class: 'extra', style: 'grid-column:1/-1' }, campo('Valor da entrada (R$)', l.entrada), campo('Entrada paga em', l.formaEntrada));
    l.el = h('div', { class: 'pag-linha' }, l.topo, l.extra);
    [l.forma, l.valor, l.parcelas, l.entrada, l.temEntrada].forEach(el => { el.addEventListener('input', () => { pintar(); aoMudar(); }); el.addEventListener('change', () => { pintar(); aoMudar(); }); });
    linhas.push(l);
    return l;
  }

  function pintar() {
    const varias = linhas.length > 1;
    linhas.forEach(l => {
      l.topo.className = 'topo' + (varias ? '' : ' unico');
      l.topo.replaceChildren(campo('Forma de pagamento', l.forma), varias ? campo('Valor (R$)', l.valor) : null,
        varias ? h('button', { type: 'button', class: 'btn sec mini', style: 'height:34px', title: 'Remover esta forma', 'aria-label': 'Remover', onclick: () => { linhas.splice(linhas.indexOf(l), 1); l.el.remove(); pintar(); aoMudar(); } }, '✕') : null);
      const prazo = l.forma.value === 'prazo';
      l.extra.hidden = !prazo;
      if (prazo) l.extra.replaceChildren(campo('Será pago depois em', l.futura, 'Forma que o cliente vai usar'), campo('Parcelas', l.parcelas, 'De 30 em 30 dias'), campo('Vencimento da 1ª parcela', l.venc),
        h('label', { class: 'marcar', style: 'align-self:center' }, l.temEntrada, 'Teve entrada?'), l.temEntrada.checked ? l.blocoEntrada : null);
    });
    const restante = +(total - linhas.reduce((s, l) => s + numero(l.valor.value), 0)).toFixed(2);
    aviso.hidden = !varias;
    if (varias) {
      aviso.className = Math.abs(restante) < 0.005 ? 'ok-box' : 'aviso-box';
      aviso.textContent = Math.abs(restante) < 0.005 ? 'As formas de pagamento fecham com o total.' : restante > 0 ? `Falta distribuir ${moeda(restante)}.` : `As formas passam do total em ${moeda(-restante)}.`;
    }
    botaoMais.textContent = varias ? '+ Adicionar outra forma' : '+ Pagar com mais de uma forma';
  }
  botaoMais.addEventListener('click', () => {
    if (linhas.length === 1 && !linhas[0].valor.value) linhas[0].valor.value = +(total / 2).toFixed(2);
    const resto = +(total - linhas.reduce((s, l) => s + numero(l.valor.value), 0)).toFixed(2);
    const l = novaLinha(resto > 0 ? resto : '');
    area.append(l.el); pintar(); aoMudar(); l.valor.focus();
  });

  area.append(novaLinha().el);
  pintar();

  return {
    el: h('div', { style: 'display:grid;gap:8px' }, area, aviso, h('div', {}, botaoMais)),
    atualizarTotal(t) { total = t; pintar(); },
    obter(t) {
      const varias = linhas.length > 1;
      const pags = linhas.map(l => {
        const p = { forma: l.forma.value, valor: varias ? numero(l.valor.value) : t };
        if (p.forma === 'prazo') {
          p.forma_futura = l.futura.value; p.parcelas = numero(l.parcelas.value) || 1; p.vencimento = l.venc.value;
          if (l.temEntrada.checked && numero(l.entrada.value) > 0) { p.entrada = numero(l.entrada.value); p.forma_entrada = l.formaEntrada.value; }
        }
        return p;
      });
      if (varias) {
        if (pags.some(p => !(p.valor > 0))) throw new Error('Informe o valor de cada forma de pagamento.');
        const soma = pags.reduce((s, p) => s + p.valor, 0);
        if (Math.abs(soma - t) > 0.005) throw new Error(`A soma das formas de pagamento (${moeda(soma)}) precisa ser igual ao total (${moeda(t)}).`);
      }
      return pags;
    },
    temPrazo: () => linhas.some(l => l.forma.value === 'prazo'),
    valorDinheiro: t => linhas.filter(l => l.forma.value === 'dinheiro').reduce((s, l) => s + (linhas.length > 1 ? numero(l.valor.value) : t), 0)
  };
}

// ------------------------------------------------------------------ formulário
async function formularioVenda(raiz, { ultima, aoLista, aoRegistrar }) {
  const carregarDados = async () => {
    const [prods, clientes] = await Promise.all([chamar('produtos:listar', { apenasAtivos: true }), chamar('parceiros:listar', { tipo: 'cliente', apenasAtivos: true })]);
    return { produtos: ordenarProdutos(prods), clientes };
  };
  let { produtos, clientes } = await carregarDados();
  const personalizados = Estado.config && Estado.config.ramo === 'personalizados';

  // cliente e datas
  const opcoesClientes = lista => [['', 'Consumidor'], ...lista.map(c => [c.id, c.nome])];
  const cliente = seletor(opcoesClientes(clientes), '');
  const data = entrada('date', { value: hojeISO(), max: hojeISO(), required: true });
  const entrega = entrada('date', { min: hojeISO() });
  const obs = h('textarea', { maxlength: 250, placeholder: personalizados ? 'Ex.: nome na caneca, tema, cores, arte, observações do pedido…' : 'Alguma observação sobre a venda (opcional)' });

  function recarregarClientes() { const v = cliente.value; cliente.replaceChildren(...opcoesClientes(clientes).map(([val, t]) => h('option', { value: val }, t))); cliente.value = v; }
  async function novoCliente() {
    const r = await abrirCadastroParceiro('cliente', null);
    if (r && r.id) { clientes = await chamar('parceiros:listar', { tipo: 'cliente', apenasAtivos: true }); recarregarClientes(); cliente.value = r.id; }
  }

  // pagamento
  const desc = entrada('number', { min: '0', step: 'any', value: 0 });
  const descPct = entrada('checkbox');
  const acr = entrada('number', { min: '0', step: 'any', value: 0 });
  const recebido = entrada('number', { min: '0', step: 'any', placeholder: '0,00' });
  const sSub = h('b', {}, moeda(0)), sDesc = h('b', {}, moeda(0)), sAcr = h('b', {}, moeda(0)), sTotal = h('b', {}, moeda(0));
  const linhaTroco = h('div', { class: 'linha', hidden: true }, h('span', {}, 'Troco'), h('b', {}, moeda(0)));
  const campoRecebido = h('div', { hidden: true }, campo('Valor recebido em dinheiro (R$)', recebido));
  const pagoSim = entrada('radio', { name: 'pago_entrega', value: 'sim' }); pagoSim.checked = true;
  const pagoNao = entrada('radio', { name: 'pago_entrega', value: 'nao' });
  const notaPago = h('small', { class: 'suave' });
  const blocoPago = h('div', { class: 'painel', style: 'padding:8px 10px;display:grid;gap:4px', hidden: true },
    h('b', {}, 'A venda já foi paga?'), h('label', { class: 'marcar' }, pagoSim, 'Sim, já foi paga'), h('label', { class: 'marcar' }, pagoNao, 'Ainda não — lançar em Contas a receber'), notaPago);
  const naoPago = () => !!entrega.value && pagoNao.checked;
  const avisoNeg = h('div', { class: 'aviso-box', hidden: true });
  const erroBox = h('div', { class: 'erro-box', role: 'alert', hidden: true });
  const labelDesc = h('span', { class: 'rot' }, 'Desconto (R$)');
  let cart = null, pag = null;

  const calc = () => {
    const sub = cart ? cart.total() : 0;
    const v = numero(desc.value);
    const desconto = Math.min(sub, descPct.checked ? sub * Math.min(v, 100) / 100 : v);
    const total = Math.max(0, +(sub - desconto + numero(acr.value)).toFixed(2));
    return { sub, desconto: +desconto.toFixed(2), total };
  };
  const atualizar = () => {
    if (!cart || !pag) return;
    const { sub, desconto, total } = calc();
    sSub.textContent = moeda(sub); sDesc.textContent = desconto ? '− ' + moeda(desconto) : moeda(0); sAcr.textContent = numero(acr.value) ? '+ ' + moeda(numero(acr.value)) : moeda(0); sTotal.textContent = moeda(total);
    cart.mostrarTotal(sub);
    pag.atualizarTotal(total);
    blocoPago.hidden = !entrega.value;
    notaPago.textContent = naoPago() ? `Será lançado em Contas a receber, com vencimento em ${dataBR(entrega.value)} (data da entrega).` : '';
    const din = pag.valorDinheiro(total);
    campoRecebido.hidden = din <= 0;
    linhaTroco.hidden = !(din > 0 && numero(recebido.value) > 0);
    if (din > 0) linhaTroco.lastChild.textContent = moeda(Math.max(0, numero(recebido.value) - din));
    const neg = cart.negativos();
    avisoNeg.hidden = !neg.length;
    if (neg.length) avisoNeg.textContent = `Atenção: ${neg.length === 1 ? 'este produto vai' : 'estes produtos vão'} ficar com estoque negativo — ${neg.join('; ')}. A venda pode ser registrada mesmo assim.`;
  };
  descPct.addEventListener('change', () => { labelDesc.textContent = descPct.checked ? 'Desconto (%)' : 'Desconto (R$)'; atualizar(); });
  [desc, acr, recebido, entrega, pagoSim, pagoNao].forEach(el => { el.addEventListener('input', atualizar); el.addEventListener('change', atualizar); });
  cart = carrinhoVenda(produtos, atualizar);
  pag = pagamentosVenda(atualizar);

  const btn = h('button', { type: 'submit', class: 'btn cheio', style: 'padding:11px' }, 'Registrar venda');
  const registrar = async e => {
    e.preventDefault();
    erroBox.hidden = true; btn.disabled = true;
    try {
      const itens = cart.obter();
      if (!itens.length) throw new Error('Adicione pelo menos um produto à venda.');
      const { desconto, total } = calc();
      const pagamentos = pag.obter(total);
      if (pag.temPrazo() && !cliente.value) throw new Error('Venda a prazo precisa de um cliente. Escolha ou cadastre um cliente.');
      if (naoPago() && !cliente.value) throw new Error('Venda ainda não paga precisa de um cliente. Escolha ou cadastre um cliente.');
      const r = await chamar('vendas:salvar', { cliente_id: cliente.value || null, data: data.value, entrega: entrega.value || null, pago: !naoPago(), desconto, acrescimo: numero(acr.value), obs: obs.value, itens, pagamentos });
      toast(`Venda #${r.id} registrada — ${moeda(r.total)}.`, 'ok');
      if (r.negativos && r.negativos.length) toast('Atenção: ' + r.negativos.map(n => `${n.nome} ficou com estoque ${qtd(n.saldo)}`).join('; '), 'erro');
      aoRegistrar(r);
    } catch (err) { erroBox.textContent = err.message; erroBox.hidden = false; btn.disabled = false; }
  };

  // atalho: tecla Alt sozinha abre a lista de todos os produtos
  let altSolo = false;
  const painel = (titulo, ...filhos) => h('section', { class: 'painel sec' }, h('h2', {}, titulo), ...filhos);
  const form = h('form', { class: 'venda-tela', onsubmit: registrar,
    onkeydown: e => { altSolo = e.key === 'Alt'; if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); },
    onkeyup: e => { if (e.key === 'Alt' && altSolo) { altSolo = false; e.preventDefault(); cart.abrirTodos(); } } },
    h('div', { class: 'venda-esq' },
      h('div', { class: 'venda-topo' },
        painel('Produtos', cart.el),
        painel('Cliente', h('div', { class: 'rolar', style: 'display:grid;gap:10px;align-content:start' },
          h('div', { class: 'com-botao' }, campo('Cliente', cliente), h('button', { type: 'button', class: 'btn sec', style: 'height:34px', onclick: () => rodar(null, novoCliente) }, '+ Novo')),
          campo('Data da venda', data), campo('Data da entrega', entrega, 'Opcional')))),
      painel(personalizados ? 'Observação / personalização' : 'Observação', obs)),
    h('div', { class: 'venda-dir' },
      painel('Pagamento', h('div', { class: 'rolar', style: 'display:grid;gap:10px;align-content:start' },
        h('div', { class: 'desc-linha' }, h('label', { class: 'campo' }, labelDesc, desc), h('label', { class: 'marcar', style: 'height:34px' }, descPct, 'em %')),
        campo('Frete / acréscimo (R$)', acr), blocoPago, pag.el, campoRecebido)),
      h('section', { class: 'painel resumo-fixo' },
        h('div', { class: 'linha' }, h('span', {}, 'Subtotal'), sSub), h('div', { class: 'linha' }, h('span', {}, 'Desconto'), sDesc), h('div', { class: 'linha' }, h('span', {}, 'Frete / acréscimo'), sAcr),
        h('div', { class: 'total' }, h('span', { class: 'suave' }, 'Total'), sTotal), linhaTroco, avisoNeg, erroBox, btn)));
  atualizar();

  raiz.append(
    cabecalho('Vendas', 'Escolha os produtos e o cliente, defina o pagamento e registre.', h('button', { type: 'button', class: 'btn sec', onclick: aoLista }, 'Ver lista de vendas')),
    ultima ? h('div', { class: 'ok-box grande', style: 'margin-bottom:10px;flex:none' },
      h('span', {}, `Venda #${ultima.id} registrada — ${moeda(ultima.total)}.${ultima.negativos && ultima.negativos.length ? ' Atenção: ' + ultima.negativos.map(n => `${n.nome} ficou com estoque ${qtd(n.saldo)}`).join('; ') + '.' : ''}`),
      barraImpressao(ultima.id)) : null,
    form);
  setTimeout(() => cart.focar(), 50);

  return {
    // chamado ao voltar para a aba: renova produtos e clientes sem mexer no que já foi preenchido
    async atualizar() {
      const novo = await carregarDados();
      produtos = novo.produtos; clientes = novo.clientes;
      cart.atualizarProdutos(produtos); recarregarClientes(); atualizar();
    }
  };
}
