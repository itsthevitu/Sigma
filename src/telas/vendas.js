// Vendas: abre direto no formulário completo; um botão leva à lista de vendas (e de lá se volta ao formulário).
Telas.vendas = {
  titulo: 'Vendas',
  async montar(raiz, params) {
    const lista = criarTelaDocumento('venda');
    const corpo = h('div', {});
    let visao = params.lista ? 'lista' : 'nova';
    let ultima = null;

    async function pintar() {
      const conteudo = h('div', {});
      try {
        if (visao === 'lista') await lista.montar(conteudo, {}, { aoNovo: () => { visao = 'nova'; pintar(); } });
        else await formularioVenda(conteudo, {
          ultima,
          aoLista: () => { visao = 'lista'; pintar(); },
          aoRegistrar: r => { ultima = r; pintar(); }
        });
      } catch (e) { conteudo.replaceChildren(h('div', { class: 'erro-box' }, e.message)); }
      corpo.replaceChildren(conteudo);
      document.querySelector('#conteudo').scrollTop = 0;
    }
    raiz.append(corpo);
    await pintar();
  }
};

async function formularioVenda(raiz, { ultima, aoLista, aoRegistrar }) {
  const [prods, clientes] = await Promise.all([chamar('produtos:listar', { apenasAtivos: true }), chamar('parceiros:listar', { tipo: 'cliente', apenasAtivos: true })]);
  const produtos = ordenarProdutos(prods);
  const ramo = ramoAtual();

  // ---- 1. cliente e data
  const opcoesClientes = lista => [['', 'Consumidor (sem cadastro)'], ...lista.map(c => [c.id, c.nome])];
  const cliente = seletor(opcoesClientes(clientes), '');
  const data = entrada('date', { value: hojeISO(), max: hojeISO(), required: true });
  const extras = ramo.venda.length ? camposDoRamo(ramo.venda) : null;

  async function novoCliente() {
    const nome = entrada('text', { required: true, maxlength: 150, placeholder: 'Nome do cliente' });
    const tel = entrada('text', { maxlength: 30, placeholder: '(00) 00000-0000' });
    const r = await modal({
      titulo: 'Novo cliente', salvar: 'Cadastrar e usar nesta venda',
      corpo: h('div', { class: 'linha-campos dois' }, campo('Nome', nome), campo('Telefone', tel), h('p', { class: 'suave span-todos' }, 'Depois você pode completar o cadastro em Clientes.')),
      aoSalvar: () => chamar('parceiros:salvar', { tipo: 'cliente', nome: nome.value, telefone: tel.value })
    });
    if (r && r.id) {
      const nova = await chamar('parceiros:listar', { tipo: 'cliente', apenasAtivos: true });
      cliente.replaceChildren(...opcoesClientes(nova).map(([v, t]) => h('option', { value: v }, t)));
      cliente.value = r.id;
    }
  }

  // ---- 3. pagamento
  const forma = seletor(Object.entries(ROTULO_FORMA), 'pix');
  const parcelas = entrada('number', { min: '1', max: '24', step: '1', value: 1 });
  const venc = entrada('date', { value: hojeISO(30) });
  const entradaValor = entrada('number', { min: '0', step: 'any', placeholder: '0,00' });
  const formaEntrada = seletor(Object.entries(ROTULO_FORMA).filter(([k]) => k !== 'prazo'), 'pix');
  const recebido = entrada('number', { min: '0', step: 'any', placeholder: '0,00' });
  const desconto = entrada('number', { min: '0', step: 'any', value: 0 });
  const descPct = entrada('number', { min: '0', max: '100', step: 'any', value: 0 });
  const acrescimo = entrada('number', { min: '0', step: 'any', value: 0 });
  const obs = entrada('text', { maxlength: 250, placeholder: 'Alguma observação sobre a venda (opcional)' });

  const blocoPrazo = h('div', { class: 'linha-campos' }, campo('Entrada / sinal (R$)', entradaValor, 'Já recebido agora'), campo('Forma da entrada', formaEntrada),
    campo('Parcelas', parcelas, 'De 30 em 30 dias'), campo('Vencimento da 1ª parcela', venc));
  const blocoDinheiro = h('div', { class: 'linha-campos' }, campo('Valor recebido (R$)', recebido, 'Para calcular o troco'));

  // ---- resumo
  const sSub = h('b', {}, moeda(0)), sDesc = h('b', {}, moeda(0)), sAcr = h('b', {}, moeda(0)), sTotal = h('b', {}, moeda(0));
  const linhaTroco = h('div', { class: 'linha' }, h('span', {}, 'Troco'), h('b', {}, moeda(0)));
  const linhaPrazo = h('div', { class: 'aviso-box', hidden: true });
  const erroBox = h('div', { class: 'erro-box', role: 'alert', hidden: true });
  let ed = null, ajustando = false;

  const totais = () => {
    const sub = ed ? ed.total() : 0, desc = Math.min(numero(desconto.value), sub), acr = numero(acrescimo.value), total = Math.max(0, sub - desc + acr);
    sSub.textContent = moeda(sub); sDesc.textContent = desc ? '− ' + moeda(desc) : moeda(0); sAcr.textContent = acr ? '+ ' + moeda(acr) : moeda(0); sTotal.textContent = moeda(total);
    const prazo = forma.value === 'prazo', din = forma.value === 'dinheiro';
    blocoPrazo.hidden = !prazo; blocoDinheiro.hidden = !din; linhaTroco.hidden = !(din && numero(recebido.value) > 0);
    if (din) linhaTroco.lastChild.textContent = moeda(Math.max(0, numero(recebido.value) - total));
    linhaPrazo.hidden = !prazo || total <= 0;
    if (prazo && total > 0) {
      const ent = numero(entradaValor.value), n = Math.max(1, Math.round(numero(parcelas.value) || 1));
      linhaPrazo.textContent = `${ent > 0 ? `Entrada de ${moeda(ent)} agora + ` : ''}${n}x de ${moeda(Math.max(0, total - ent) / n)}`;
    }
  };
  // desconto em R$ e em % andam juntos
  desconto.addEventListener('input', () => { if (ajustando) return; ajustando = true; const sub = ed.total(); descPct.value = sub ? +(numero(desconto.value) / sub * 100).toFixed(2) : 0; ajustando = false; totais(); });
  descPct.addEventListener('input', () => { if (ajustando) return; ajustando = true; desconto.value = +(ed.total() * numero(descPct.value) / 100).toFixed(2); ajustando = false; totais(); });
  [forma, parcelas, entradaValor, recebido, acrescimo].forEach(el => el.addEventListener('input', totais));

  ed = editorItens({ produtos, modo: 'venda', aoMudar: () => { if (ed) { if (numero(descPct.value) > 0 && !ajustando) { ajustando = true; desconto.value = +(ed.total() * numero(descPct.value) / 100).toFixed(2); ajustando = false; } totais(); } } });

  const registrar = async e => {
    e.preventDefault();
    erroBox.hidden = true;
    btn.disabled = true;
    try {
      const itens = ed.obter();
      if (!itens.length) throw new Error('Adicione pelo menos um produto à venda.');
      const r = await chamar('vendas:salvar', {
        cliente_id: cliente.value || null, data: data.value, forma: forma.value, parcelas: numero(parcelas.value), vencimento: venc.value,
        entrada: numero(entradaValor.value), forma_entrada: formaEntrada.value, desconto: numero(desconto.value), acrescimo: numero(acrescimo.value),
        obs: obs.value, extras: extras ? extras.valores() : null, itens
      });
      toast(`Venda #${r.id} registrada — ${moeda(r.total)}.`, 'ok');
      aoRegistrar(r);
    } catch (err) { erroBox.textContent = err.message; erroBox.hidden = false; erroBox.scrollIntoView({ block: 'nearest' }); btn.disabled = false; }
  };
  const btn = h('button', { type: 'submit', class: 'btn cheio', style: 'padding:11px' }, 'Registrar venda');

  const passo = (n, t) => h('div', { class: 'passo-titulo' }, h('span', { class: 'passo' }, String(n)), t);
  const form = h('form', { onsubmit: registrar, onkeydown: e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); } },
    h('div', { class: 'venda-grade' },
      h('div', { class: 'esq' },
        h('section', { class: 'painel secao' }, passo(1, 'Cliente e data'),
          h('div', { class: 'linha-campos', style: 'grid-template-columns: 2fr 1fr' },
            h('div', { class: 'com-botao' }, campo('Cliente', cliente), h('button', { type: 'button', class: 'btn sec', onclick: () => rodar(null, novoCliente) }, '+ Novo cliente')),
            campo('Data da venda', data)),
          extras ? extras.el : null),
        h('section', { class: 'painel secao' }, passo(2, 'Produtos'), ed.el),
        h('section', { class: 'painel secao' }, passo(3, 'Pagamento'),
          h('div', { class: 'linha-campos' }, campo('Forma de pagamento', forma), campo('Desconto (R$)', desconto), campo('Desconto (%)', descPct), campo('Frete / acréscimo (R$)', acrescimo)),
          blocoDinheiro, blocoPrazo, campo('Observação', obs))),
      h('aside', { class: 'painel resumo-venda' },
        h('h2', { style: 'font-size:15px' }, 'Resumo da venda'),
        h('div', { class: 'linha' }, h('span', {}, 'Subtotal'), sSub), h('div', { class: 'linha' }, h('span', {}, 'Desconto'), sDesc), h('div', { class: 'linha' }, h('span', {}, 'Frete / acréscimo'), sAcr),
        h('div', { class: 'total' }, h('span', { class: 'suave' }, 'Total'), sTotal),
        linhaTroco, linhaPrazo, erroBox, btn)));
  totais();

  raiz.append(
    cabecalho('Vendas', 'Preencha os dados e registre. O estoque baixa e o dinheiro entra no financeiro sozinho.',
      h('button', { type: 'button', class: 'btn sec', onclick: aoLista }, 'Ver lista de vendas')),
    ultima ? h('div', { class: 'ok-box', style: 'margin-bottom:14px' }, `Venda #${ultima.id} registrada — ${moeda(ultima.total)}. `, h('button', { type: 'button', class: 'btn-link', onclick: aoLista }, 'Ver na lista')) : null,
    form);
}
