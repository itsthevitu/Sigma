/* Comprovante de venda (DAV): A4 completo ou cupom para impressora térmica. Serve para imprimir, salvar em PDF e enviar pelo WhatsApp. */
const MODELOS_IMPRESSAO = [['a4', 'A4 completo'], ['cupom80', 'Cupom 80 mm (térmica)'], ['cupom58', 'Cupom 58 mm (térmica)']];
const larguraCupom = modelo => (modelo === 'cupom80' ? 80 : modelo === 'cupom58' ? 58 : 0);

function dadosEmpresa() {
  const c = Estado.config || {};
  return { nome: c.empresa || 'Minha empresa', doc: c.empresa_doc || '', tel: c.empresa_tel || '', end: c.empresa_end || '', msg: c.empresa_msg || '', logo: logoEmpresaSrc('comprovante') || '' };
}

// reúne o que vai no comprovante, igual para os dois modelos
function dadosComprovante(v) {
  let ex = {};
  try { ex = JSON.parse(v.extras || '{}') || {}; } catch (_) {}
  const pags = (v.pagamentos && v.pagamentos.length ? v.pagamentos : [{ forma: v.forma, valor: v.total }]);
  return {
    numero: v.id, data: dataHora(v.criado_em), entrega: (v.entrega || ex.entrega) ? dataBR(v.entrega || ex.entrega) : '', cliente: v.cliente || 'Consumidor',
    itens: v.itens.map(i => ({ codigo: i.codigo, nome: i.nome, un: i.unidade, qtd: Number(i.quantidade), preco: Number(i.preco_unit), sub: Number(i.quantidade) * Number(i.preco_unit) })),
    pags: pags.map(p => ({ forma: ROTULO_FORMA[p.forma] || p.forma, valor: Number(p.valor), detalhe: p.detalhe || '' })),
    subtotal: Number(v.subtotal), desconto: Number(v.desconto), acrescimo: Number(v.acrescimo), total: Number(v.total), obs: v.obs || '', cancelada: v.status === 'cancelada'
  };
}

const CSP = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:">';

function htmlA4(d, e) {
  const linhas = d.itens.map((i, n) => `<tr><td>${n + 1}</td><td>${esc(i.codigo)}</td><td>${esc(i.nome)}</td><td class="d">${qtd(i.qtd)} ${esc(i.un)}</td><td class="d">${moeda(i.preco)}</td><td class="d">${moeda(i.sub)}</td></tr>`).join('');
  const pags = d.pags.map(p => `<tr><td>${esc(p.forma)}${p.detalhe ? ` <span class="s">(${esc(p.detalhe)})</span>` : ''}</td><td class="d">${moeda(p.valor)}</td></tr>`).join('');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">${CSP}<title>Venda ${d.numero}</title><style>
    *{box-sizing:border-box} body{font:12px/1.45 "Segoe UI",Arial,sans-serif;color:#1b2523;margin:0;padding:6mm}
    .topo{display:flex;justify-content:space-between;gap:16px;border-bottom:2px solid #1b2523;padding-bottom:10px;margin-bottom:12px}
    .emp{display:flex;gap:12px;align-items:center}.emp img{max-height:64px;max-width:160px}.emp h1{font-size:20px;margin:0 0 2px}.emp div{color:#444}
    .doc{text-align:right}.doc b{display:block;font-size:15px}.doc span{color:#555}
    .caixa{display:grid;grid-template-columns:1fr 1fr;gap:6px 24px;margin-bottom:12px}.caixa div span{color:#666;display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:.03em}
    table{width:100%;border-collapse:collapse}th{background:#eef2f1;text-align:left;padding:6px 8px;font-size:11px;border-bottom:1.5px solid #1b2523}
    td{padding:6px 8px;border-bottom:1px solid #dde3e1}.d{text-align:right;white-space:nowrap}.s{color:#666}
    .lado{display:grid;grid-template-columns:1.2fr 1fr;gap:24px;margin-top:14px;align-items:start}
    .tot div{display:flex;justify-content:space-between;padding:3px 0}.tot .g{font-size:17px;font-weight:700;border-top:1.5px solid #1b2523;margin-top:4px;padding-top:6px}
    .obs{margin-top:12px;padding:8px 10px;border:1px solid #cfd8d5;border-radius:6px;white-space:pre-wrap}
    .rod{margin-top:18px;text-align:center;color:#555;font-size:11px}.cancel{color:#b0352a;font-weight:700;text-align:center;font-size:16px;margin-bottom:8px}
    </style></head><body>
    ${d.cancelada ? '<div class="cancel">VENDA CANCELADA</div>' : ''}
    <div class="topo"><div class="emp">${e.logo ? `<img src="${e.logo}" alt="">` : ''}<div><h1>${esc(e.nome)}</h1>${e.doc ? `<div>CNPJ/CPF: ${esc(e.doc)}</div>` : ''}${e.end ? `<div>${esc(e.end)}</div>` : ''}${e.tel ? `<div>Tel.: ${esc(e.tel)}</div>` : ''}</div></div>
    <div class="doc"><b>DOCUMENTO AUXILIAR DE VENDA</b><span>Nº ${d.numero}</span><br><span>${esc(d.data)}</span></div></div>
    <div class="caixa"><div><span>Cliente</span>${esc(d.cliente)}</div><div><span>Data da venda</span>${esc(d.data)}</div>${d.entrega ? `<div><span>Data de entrega</span>${esc(d.entrega)}</div>` : ''}</div>
    <table><thead><tr><th>#</th><th>Código</th><th>Descrição</th><th class="d">Qtd.</th><th class="d">Valor unit.</th><th class="d">Subtotal</th></tr></thead><tbody>${linhas}</tbody></table>
    <div class="lado"><div><table><thead><tr><th>Forma de pagamento</th><th class="d">Valor</th></tr></thead><tbody>${pags}</tbody></table></div>
    <div class="tot"><div><span>Subtotal</span><span>${moeda(d.subtotal)}</span></div>${d.desconto ? `<div><span>Desconto</span><span>− ${moeda(d.desconto)}</span></div>` : ''}${d.acrescimo ? `<div><span>Frete / acréscimo</span><span>+ ${moeda(d.acrescimo)}</span></div>` : ''}<div class="g"><span>TOTAL</span><span>${moeda(d.total)}</span></div></div></div>
    ${d.obs ? `<div class="obs"><b>Observação:</b> ${esc(d.obs)}</div>` : ''}
    <div class="rod">${e.msg ? `${esc(e.msg)}<br>` : ''}Documento sem valor fiscal.</div></body></html>`;
}

function htmlCupom(d, e, largura) {
  const estreito = largura <= 58;
  const lin = (a, b) => `<div class="l"><span>${a}</span><span>${b}</span></div>`;
  const itens = d.itens.map((i, n) => `<div class="it"><div>${String(n + 1).padStart(2, '0')} ${esc(i.codigo)} ${esc(i.nome)}</div>${lin(`${qtd(i.qtd)} ${esc(i.un)} x ${moeda(i.preco)}`, moeda(i.sub))}</div>`).join('');
  const pags = d.pags.map(p => lin(esc(p.forma), moeda(p.valor)) + (p.detalhe ? `<div class="s">${esc(p.detalhe)}</div>` : '')).join('');
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">${CSP}<title>Venda ${d.numero}</title><style>
    *{box-sizing:border-box} html,body{margin:0;background:#fff} body{width:${largura}mm;padding:3mm ${estreito ? 2 : 3}mm 5mm;font:${estreito ? 10.5 : 12}px/1.35 "Courier New",Consolas,monospace;color:#000}
    .c{text-align:center}.n{font-weight:700}.g{font-size:${estreito ? 13 : 15}px;font-weight:700}.s{font-size:${estreito ? 9.5 : 10.5}px}
    .l{display:flex;justify-content:space-between;gap:6px}.l span:last-child{white-space:nowrap;text-align:right}
    .lg{max-width:100%;max-height:20mm;filter:grayscale(1) contrast(1.3);margin-bottom:3px}
    hr{border:0;border-top:1px dashed #000;margin:5px 0}.it{margin-bottom:3px}.ob{white-space:pre-wrap;word-break:break-word}
    </style></head><body>
    ${d.cancelada ? '<div class="c g">*** VENDA CANCELADA ***</div><hr>' : ''}
    ${e.logo ? `<div class="c"><img class="lg" src="${e.logo}" alt=""></div>` : ''}<div class="c n g">${esc(e.nome)}</div>
    ${e.doc ? `<div class="c s">CNPJ/CPF: ${esc(e.doc)}</div>` : ''}${e.end ? `<div class="c s">${esc(e.end)}</div>` : ''}${e.tel ? `<div class="c s">Tel.: ${esc(e.tel)}</div>` : ''}
    <hr><div class="c n">DOCUMENTO AUXILIAR DE VENDA</div><div class="c">Venda nº ${d.numero}</div>
    <hr>${lin('Data', esc(d.data))}${d.entrega ? lin('Entrega', esc(d.entrega)) : ''}<div>Cliente: ${esc(d.cliente)}</div>
    <hr><div class="n">ITENS</div>${itens}
    <hr>${lin('Subtotal', moeda(d.subtotal))}${d.desconto ? lin('Desconto', '- ' + moeda(d.desconto)) : ''}${d.acrescimo ? lin('Frete/acrésc.', '+ ' + moeda(d.acrescimo)) : ''}
    <div class="l g"><span>TOTAL</span><span>${moeda(d.total)}</span></div>
    <hr><div class="n">PAGAMENTO</div>${pags}
    ${d.obs ? `<hr><div class="n">OBSERVAÇÃO</div><div class="ob">${esc(d.obs)}</div>` : ''}
    <hr><div class="c s">${e.msg ? `${esc(e.msg)}<br>` : ''}Documento sem valor fiscal</div></body></html>`;
}

const htmlVenda = (v, modelo) => (modelo === 'a4' ? htmlA4(dadosComprovante(v), dadosEmpresa()) : htmlCupom(dadosComprovante(v), dadosEmpresa(), larguraCupom(modelo)));

// texto para colar no WhatsApp
function textoVenda(v) {
  const d = dadosComprovante(v), e = dadosEmpresa();
  const l = [`*${e.nome}*`, e.tel ? `Tel.: ${e.tel}` : '', `*Venda nº ${d.numero}* — ${d.data}`, `Cliente: ${d.cliente}`, d.entrega ? `Entrega: ${d.entrega}` : '', '', '*Itens*',
    ...d.itens.map(i => `• ${qtd(i.qtd)} ${i.un} ${i.nome} — ${moeda(i.sub)}`), '',
    d.desconto ? `Desconto: − ${moeda(d.desconto)}` : '', d.acrescimo ? `Frete/acréscimo: + ${moeda(d.acrescimo)}` : '', `*Total: ${moeda(d.total)}*`, '',
    '*Pagamento*', ...d.pags.map(p => `• ${p.forma}: ${moeda(p.valor)}${p.detalhe ? ` (${p.detalhe})` : ''}`), d.obs ? `\nObs.: ${d.obs}` : '', e.msg ? `\n${e.msg}` : ''];
  return l.filter(x => x !== '' || true).join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// botões Imprimir / Salvar PDF / Copiar texto para uma venda já registrada
function barraImpressao(vendaId) {
  const modelo = seletor(MODELOS_IMPRESSAO, (Estado.config && Estado.config.modelo_impressao) || 'a4', { style: 'width:auto;min-width:170px' });
  const carregar = () => chamar('vendas:obter', { id: vendaId });
  const imprimir = () => rodar(null, async () => {
    const v = await carregar();
    const r = await window.sigma.imprimirHtml(htmlVenda(v, modelo.value), { larguraMm: larguraCupom(modelo.value) });
    if (r && !r.ok && r.motivo && !/cancel/i.test(r.motivo)) toast('Não foi possível imprimir: ' + r.motivo, 'erro');
  });
  const pdf = () => rodar(null, async () => {
    const v = await carregar();
    const caminho = await window.sigma.exportarPDF(`venda_${vendaId}.pdf`, htmlVenda(v, modelo.value), { larguraMm: larguraCupom(modelo.value) });
    if (caminho) { toast('PDF salvo. Agora é só enviar pelo WhatsApp.', 'ok'); window.sigma.mostrarArquivo(caminho); }
  });
  const copiar = () => rodar(null, async () => {
    const v = await carregar();
    await navigator.clipboard.writeText(textoVenda(v));
    toast('Texto copiado. Cole na conversa do WhatsApp.', 'ok');
  });
  return h('div', { class: 'barra-impressao' }, modelo,
    h('button', { type: 'button', class: 'btn', onclick: imprimir }, 'Imprimir'),
    h('button', { type: 'button', class: 'btn sec', onclick: pdf }, 'Salvar PDF'),
    h('button', { type: 'button', class: 'btn sec', onclick: copiar }, 'Copiar para WhatsApp'));
}
