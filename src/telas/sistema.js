// Formulário de conexão com o MySQL (usado na primeira execução e em Configurações)
function formularioConexao(cfg, aoConectar) {
  const c = {
    host: entrada('text', { value: cfg.DB_HOST, required: true, placeholder: 'localhost ou endereço do servidor' }),
    porta: entrada('number', { value: cfg.DB_PORT, min: '1', max: '65535', required: true }),
    usuario: entrada('text', { value: cfg.DB_USER, required: true }),
    senha: entrada('password', { placeholder: cfg.senhaDefinida ? '(manter a senha atual)' : '' }),
    banco: entrada('text', { value: cfg.DB_NAME, required: true, pattern: '[A-Za-z0-9_$]+' }),
    ssl: entrada('checkbox')
  };
  c.ssl.checked = cfg.DB_SSL === 'true';
  const msg = h('p', { class: 'msg-erro', role: 'alert' });
  const coletar = () => ({ DB_HOST: c.host.value, DB_PORT: c.porta.value, DB_USER: c.usuario.value, DB_PASSWORD: c.senha.value, DB_NAME: c.banco.value, DB_SSL: c.ssl.checked ? 'true' : 'false' });
  const testar = h('button', { type: 'button', class: 'btn sec', onclick: async () => {
    msg.className = 'msg-erro'; msg.textContent = '';
    testar.disabled = true;
    try { await chamar('db:testar', coletar()); msg.className = 'msg-ok'; msg.textContent = 'Conexão com o servidor funcionando.'; }
    catch (e) { msg.textContent = e.message; } finally { testar.disabled = false; }
  } }, 'Testar conexão');
  const salvar = h('button', { type: 'submit', class: 'btn' }, 'Salvar e conectar');
  return h('form', { style: 'display:grid;gap:12px', onsubmit: async e => {
    e.preventDefault(); msg.className = 'msg-erro'; msg.textContent = ''; salvar.disabled = true;
    try { await chamar('db:config-salvar', coletar()); await aoConectar(); }
    catch (err) { msg.textContent = err.message; } finally { salvar.disabled = false; }
  } },
    h('div', { class: 'linha-campos', style: 'grid-template-columns:3fr 1fr' }, campo('Servidor', c.host), campo('Porta', c.porta)),
    h('div', { class: 'linha-campos dois' }, campo('Usuário', c.usuario), campo('Senha', c.senha)),
    campo('Nome do banco', c.banco, 'Criado automaticamente se não existir'),
    h('label', { class: 'marcar' }, c.ssl, 'Usar conexão segura (SSL) — necessário em bancos na nuvem'),
    msg, h('div', { style: 'display:flex;gap:8px;justify-content:flex-end' }, testar, salvar),
    cfg.arquivo ? h('p', { class: 'suave' }, `Configuração gravada em ${cfg.arquivo}`) : null);
}

const kb = n => n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

Telas.config = {
  titulo: 'Configurações',
  cache: false,
  async montar(raiz) {
    const info = Estado.info || await window.sigma.info();
    const est = await chamar('armazenamento:estado');
    const secao = (titulo, ...filhos) => h('section', { class: 'painel secao' }, h('h2', {}, titulo), ...filhos);
    const painelAba = (...secoes) => h('div', { class: 'painel-rolagem' }, h('div', { class: 'cfg-grade' }, secoes));
    const salvarCfg = async (dados, msg) => { Estado.config = await chamar('config:salvar', dados); toast(msg, 'ok'); };

    // ---- Geral: onde guardar os dados + sobre/atualização
    const modoEl = h('div', { class: 'escolhas duas' }, [['local', 'Neste computador', 'Arquivo no seu computador. Não precisa instalar nada.'], ['mysql', 'Banco de dados', 'MySQL. Para usar em mais de um computador.']].map(([id, t, d]) =>
      h('button', { type: 'button', class: 'escolha' + (id === est.modo ? ' ativa' : ''), onclick: async () => {
        if (id === est.modo) return;
        const ok = await confirmar(`Passar a guardar ${id === 'local' ? 'neste computador' : 'no banco de dados'}?`, { titulo: 'Trocar onde os dados ficam', ok: 'Trocar',
          detalhe: 'Cada lugar tem os seus próprios dados: o que você cadastrou aqui não é copiado para o outro. Você poderá voltar quando quiser. Será preciso entrar de novo.' });
        if (!ok) return;
        await rodar(null, async () => { const st = await chamar('armazenamento:definir', { modo: id }); if (!st.conectado) return telaConexao(st.erro); await sair(); });
      } }, h('b', {}, t), h('span', {}, d))));
    const btnAtu = h('button', { class: 'btn sec', onclick: () => rodar(btnAtu, async () => {
      const r = await window.sigma.verificarAtualizacao();
      const msg = { 'sem-repo': 'Informe o repositório do GitHub (GITHUB_REPO) no arquivo .env para receber atualizações.', atualizado: `Você já está na versão mais recente (${r.versaoAtual}).`,
        adiada: `Atualização para ${r.versao} adiada.`, erro: `Não foi possível verificar agora.${r.mensagem ? ' ' + r.mensagem : ''}`, ocupado: 'Já há uma verificação em andamento.' }[r.estado];
      if (msg) toast(msg, r.estado === 'erro' || r.estado === 'sem-repo' ? 'erro' : '');
    }) }, 'Verificar atualizações');
    const geral = [secao('Onde os dados ficam guardados', modoEl, est.modo === 'local' ? h('p', { class: 'suave' }, `Arquivo: ${est.arquivo || ''}`) : null)];
    if (ehAdmin() && est.modo === 'mysql') geral.push(secao('Conexão com o banco de dados', h('p', { class: 'suave' }, 'Ao salvar, o programa reconecta e pede o login novamente.'),
      formularioConexao(await chamar('db:config-ler'), async () => { toast('Conexão atualizada.', 'ok'); await sair(); })));
    geral.push(secao('Sobre e atualização', h('p', {}, `${info.nome} · versão ${info.versao}`),
      h('p', { class: 'suave' }, info.repo ? `Atualizações pelo GitHub: ${info.repo}` : 'Atualizações pelo GitHub: repositório não configurado (GITHUB_REPO no arquivo .env).'),
      h('p', { class: 'suave' }, `Programa instalado em: ${info.pasta}`), h('p', { class: 'suave' }, `Seus dados e backups ficam em: ${info.dados}`), h('div', {}, btnAtu)));

    // ---- Empresa e impressão
    const cfg = Estado.config;
    const emp = { empresa: entrada('text', { value: cfg.empresa || '', maxlength: 150 }), empresa_doc: mascara(entrada('text', { value: cfg.empresa_doc || '', maxlength: 18 }), 'doc'),
      empresa_tel: mascara(entrada('text', { value: cfg.empresa_tel || '', maxlength: 15 }), 'tel'), empresa_end: entrada('text', { value: cfg.empresa_end || '', maxlength: 150, placeholder: 'Rua, número, bairro, cidade' }),
      empresa_msg: entrada('text', { value: cfg.empresa_msg || '', maxlength: 200, placeholder: 'Ex.: Obrigado pela preferência!' }) };
    const modelo = seletor(MODELOS_IMPRESSAO, cfg.modelo_impressao || 'a4');
    const vendaTeste = () => ({ id: 123, criado_em: hoje2() + ' 14:30:00', cliente: 'Cliente de exemplo', extras: JSON.stringify({ entrega: hojeISO(5) }), status: 'ativa', subtotal: 130, desconto: 10, acrescimo: 0, total: 120,
      obs: 'Exemplo de observação / personalização do pedido.', forma: 'misto', itens: [{ codigo: '0001', nome: 'Caneca personalizada', unidade: 'un', quantidade: 2, preco_unit: 40 }, { codigo: '0002', nome: 'Topo de bolo', unidade: 'un', quantidade: 1, preco_unit: 50 }],
      pagamentos: [{ forma: 'pix', valor: 70, detalhe: '' }, { forma: 'prazo', valor: 50, detalhe: '2x; depois em boleto' }] });
    const hoje2 = () => hojeISO();
    const testar = (acao) => rodar(null, async () => {
      const antes = Estado.config; Estado.config = { ...cfg, ...Object.fromEntries(Object.entries(emp).map(([k, el]) => [k, el.value])) };
      try {
        const html = htmlVenda(vendaTeste(), modelo.value), opc = { larguraMm: larguraCupom(modelo.value) };
        if (acao === 'imprimir') await window.sigma.imprimirHtml(html, opc);
        else { const c = await window.sigma.exportarPDF('modelo_de_teste.pdf', html, opc); if (c) { toast('PDF de teste salvo.', 'ok'); window.sigma.mostrarArquivo(c); } }
      } finally { Estado.config = antes; }
    });
    // logo da empresa: escolha a imagem e onde ela aparece
    const logo = { src: cfg.empresa_logo || '' };
    const locaisAtivos = new Set(String(cfg.logo_locais || '').split(',').filter(Boolean));
    const LOCAIS_LOGO = [['login', 'Tela de login'], ['menu', 'Topo do menu lateral'], ['inicio', 'Tela inicial'], ['comprovante', 'Comprovante de venda (A4 e cupom)']];
    const prevLogo = h('div', { class: 'logo-prev' });
    const pintarLogo = () => prevLogo.replaceChildren(logo.src ? h('img', { src: logo.src, alt: 'Logo', style: 'max-height:76px;max-width:100%;object-fit:contain' }) : h('span', { class: 'suave' }, 'Nenhuma logo escolhida'));
    const arquivoLogo = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true });
    arquivoLogo.addEventListener('change', async () => {
      const f = arquivoLogo.files[0];
      if (!f) return;
      try { logo.src = await imagemParaLogo(f); pintarLogo(); } catch (e) { falha(e); }
      arquivoLogo.value = '';
    });
    pintarLogo();
    const checksLogo = LOCAIS_LOGO.map(([id, t]) => { const c = entrada('checkbox'); c.checked = locaisAtivos.has(id); return { id, t, c }; });
    const secaoLogo = secao('Logo da empresa', h('p', { class: 'suave' }, 'Use PNG ou JPG (de preferência com fundo transparente). Marque onde ela deve aparecer.'), prevLogo, arquivoLogo,
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        h('button', { type: 'button', class: 'btn sec', onclick: () => arquivoLogo.click() }, 'Escolher imagem…'),
        h('button', { type: 'button', class: 'btn sec', onclick: () => { logo.src = ''; pintarLogo(); } }, 'Remover logo')),
      h('div', { style: 'display:grid;gap:6px' }, checksLogo.map(({ t, c }) => h('label', { class: 'marcar' }, c, t))),
      h('div', {}, h('button', { class: 'btn', onclick: e => rodar(e.currentTarget, async () => {
        await salvarCfg({ empresa_logo: logo.src, logo_locais: checksLogo.filter(x => x.c.checked).map(x => x.id).join(',') }, logo.src ? 'Logo salva.' : 'Logo removida.');
        montarMenu();
      }) }, 'Salvar logo')));

    const empresaAba = ehAdmin() ? [
      secao('Dados da empresa (saem no comprovante)', campo('Nome da empresa', emp.empresa), campo('CNPJ / CPF', emp.empresa_doc), campo('Telefone / WhatsApp', emp.empresa_tel), campo('Endereço', emp.empresa_end), campo('Mensagem no rodapé', emp.empresa_msg),
        h('div', {}, h('button', { class: 'btn', onclick: e => rodar(e.currentTarget, () => salvarCfg(Object.fromEntries(Object.entries(emp).map(([k, el]) => [k, el.value])), 'Dados da empresa salvos.')) }, 'Salvar dados da empresa'))),
      secao('Modelo do comprovante de venda', h('p', { class: 'suave' }, 'Escolha o modelo usado por padrão ao imprimir ou salvar em PDF. Na hora de imprimir você ainda pode trocar.'),
        campo('Modelo padrão', modelo, 'A4 completo para impressora comum; cupom para impressora térmica (80 ou 58 mm).'),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
          h('button', { class: 'btn', onclick: e => rodar(e.currentTarget, () => salvarCfg({ modelo_impressao: modelo.value }, 'Modelo salvo.')) }, 'Salvar modelo'),
          h('button', { class: 'btn sec', onclick: () => testar('imprimir') }, 'Imprimir teste'), h('button', { class: 'btn sec', onclick: () => testar('pdf') }, 'Salvar PDF de teste'))),
      secaoLogo
    ] : [h('p', { class: 'suave' }, 'Somente o administrador pode alterar estes dados.')];
    if (ehAdmin()) empresaAba[0].classList.add('alta');

    // ---- Negócio (ramo)
    const produz = entrada('checkbox'); produz.checked = usaProducao();
    let ramoEscolhido = cfg.ramo;
    const ramo = escolhaRamo(id => { ramoEscolhido = id; produz.checked = RAMOS[id].producao; }, cfg.ramo);
    const negocio = ehAdmin() ? [secao('Ramo do negócio', h('p', { class: 'suave' }, 'O ramo define os campos que aparecem nos produtos. Os dados já cadastrados não são apagados.'), ramo.el,
      h('label', { class: 'marcar' }, produz, 'Eu mesmo(a) produzo o que vendo (mostra matérias-primas, receitas e "Produzir")'),
      h('div', {}, h('button', { class: 'btn', onclick: e => rodar(e.currentTarget, async () => { await salvarCfg({ ramo: ramoEscolhido, usa_producao: produz.checked }, 'Ramo atualizado.'); limparCache(); montarMenu(); }) }, 'Salvar ramo')))] : [h('p', { class: 'suave' }, 'Somente o administrador pode alterar o ramo.')];

    // ---- Aparência
    const cor = lerCores() || CORES_PADRAO;
    const dest = entrada('color', { value: cor.destaque }), menuCor = entrada('color', { value: cor.menu });
    const aplicar = () => salvarCores({ destaque: dest.value, menu: menuCor.value });
    dest.addEventListener('input', aplicar); menuCor.addEventListener('input', aplicar);
    const lc = lerCoresLogo() || CORES_LOGO_PADRAO;
    const menuAtual = (lerCores() || CORES_PADRAO).menu;
    const segueMenu = entrada('checkbox'); segueMenu.checked = !lc.fundo;
    const logoFundo = entrada('color', { value: lc.fundo || menuAtual }), logoSimbolo = entrada('color', { value: lc.simbolo || '#ffffff' });
    const aplicarLogo = () => salvarCoresLogo({ fundo: segueMenu.checked ? '' : logoFundo.value, simbolo: logoSimbolo.value });
    [logoFundo, logoSimbolo].forEach(i => i.addEventListener('input', () => { if (i === logoFundo) segueMenu.checked = false; aplicarLogo(); }));
    segueMenu.addEventListener('change', aplicarLogo);
    const secaoLogoSigma = secao('Logo do Sigma', h('p', { class: 'suave' }, 'Mude as cores do logo que aparece na barra de título e na tela de entrada. (O ícone do programa no Windows não muda.)'),
      h('div', { style: 'display:flex;align-items:center;gap:14px' }, h('div', { style: 'background:var(--chrome);padding:10px;border-radius:10px' }, logoSigma(60)), h('div', { class: 'cores-prontas' }, CORES_LOGO_PRONTAS.map(([nome, f, sm]) => h('button', { type: 'button', class: 'cor-pronta', title: nome, 'aria-label': nome,
        style: `background:linear-gradient(135deg, ${f || menuAtual} 50%, ${sm} 50%)`, onclick: () => { segueMenu.checked = !f; if (f) logoFundo.value = f; logoSimbolo.value = sm; aplicarLogo(); } })))),
      h('div', { class: 'linha-campos', style: 'grid-template-columns: auto auto 1fr' }, campo('Cor do Σ', logoSimbolo), campo('Cor do fundo', logoFundo), h('label', { class: 'marcar', style: 'align-self:center' }, segueMenu, 'Fundo igual ao do menu')),
      h('div', {}, h('button', { class: 'btn sec', onclick: () => { salvarCoresLogo(null); segueMenu.checked = true; logoSimbolo.value = '#ffffff'; logoFundo.value = menuAtual; } }, 'Cores originais do logo')));
    const aparencia = [secao('Cores do sistema', h('p', { class: 'suave' }, 'Escolha um conjunto pronto ou monte o seu. A mudança aparece na hora e fica guardada neste computador.'),
      h('div', { class: 'cores-prontas' }, CORES_PRONTAS.map(([nome, d, m]) => h('button', { type: 'button', class: 'cor-pronta', title: nome, 'aria-label': nome,
        style: `background:linear-gradient(135deg, ${d} 50%, ${m} 50%)`, onclick: () => { dest.value = d; menuCor.value = m; aplicar(); } }))),
      h('div', { class: 'linha-campos', style: 'grid-template-columns: auto auto 1fr' },
        campo('Cor de destaque', dest, 'Botões e links'), campo('Cor do menu', menuCor, 'Menu e barra de título'),
        h('div', { style: 'align-self:center' }, h('button', { class: 'btn sec', onclick: () => { salvarCores(null); dest.value = CORES_PADRAO.destaque; menuCor.value = CORES_PADRAO.menu; } }, 'Cores originais')))), secaoLogoSigma];

    // ---- Dados e backup
    const areaBackup = h('div', {});
    const restaurar = async (arquivo, nome) => {
      const ok = await confirmar(`Restaurar "${nome}"?`, { titulo: 'Restaurar backup', ok: 'Restaurar', perigo: true,
        detalhe: 'Todos os dados atuais serão substituídos pelo conteúdo do backup. Antes de restaurar, o programa guarda uma cópia de segurança. Depois você precisará entrar de novo.' });
      if (!ok) return;
      await rodar(null, async () => { await chamar('backup:restaurar', { arquivo }); toast('Backup restaurado.', 'ok'); await sair(); });
    };
    const pintarBackups = async () => {
      const b = await chamar('backup:listar');
      areaBackup.replaceChildren(h('p', { class: 'suave' }, `Pasta dos backups: ${b.pasta}`),
        h('div', { style: 'max-height:210px;overflow:auto' }, tabela({ linhas: b.arquivos, vazioTitulo: 'Nenhum backup ainda', vazioTexto: 'Gere o primeiro backup agora.', colunas: [
          { t: 'Arquivo', k: 'nome' }, { t: 'Data', f: a => dataHora(a.data.replace('T', ' ')) }, { t: 'Tamanho', dir: true, f: a => kb(a.tamanho) },
          { t: '', cls: 'acoes', f: a => h('button', { class: 'btn sec mini', onclick: () => restaurar(a.arquivo, a.nome) }, 'Restaurar') }] })));
    };
    const dados = ehAdmin() ? [
      secao('Backup (cópia de segurança)', h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap' },
        h('button', { class: 'btn', onclick: e => rodar(e.currentTarget, async () => { const r = await chamar('backup:gerar'); toast(`Backup salvo: ${r.nome}`, 'ok'); window.sigma.mostrarArquivo(r.arquivo); pintarBackups(); }) }, 'Gerar backup agora'),
        h('button', { class: 'btn sec', onclick: () => rodar(null, async () => { const a = await window.sigma.escolherBackup(); if (a) restaurar(a, a.split(/[\\/]/).pop()); }) }, 'Restaurar de um arquivo…')), areaBackup),
      secao('Exportar em DBF', h('p', { class: 'suave' }, 'Gera uma cópia dos seus dados em arquivos .DBF (um por tabela: produtos, vendas, clientes…). Abre no Excel, LibreOffice, Access e programas de contabilidade. As senhas não são exportadas.'),
        h('div', {}, h('button', { class: 'btn', onclick: e => rodar(e.currentTarget, async () => {
          const pasta = await window.sigma.escolherPasta();
          if (!pasta) return;
          const r = await chamar('backup:dbf', { pasta });
          toast(`Exportado: ${r.arquivos.length} arquivos .DBF.`, 'ok'); window.sigma.mostrarArquivo(r.pasta);
        }) }, 'Exportar backup em .DBF…')))
    ] : [h('p', { class: 'suave' }, 'Somente o administrador pode fazer backup.')];
    if (ehAdmin()) await pintarBackups();

    // ---- Conta
    const at = entrada('password', { required: true, autocomplete: 'current-password' }), nv = entrada('password', { required: true, minlength: 6, autocomplete: 'new-password' }), nv2 = entrada('password', { required: true, minlength: 6, autocomplete: 'new-password' });
    const conta = [h('form', { class: 'painel secao', onsubmit: async e => {
      e.preventDefault();
      if (nv.value !== nv2.value) return toast('As senhas novas não conferem.', 'erro');
      await rodar(null, async () => { await chamar('auth:trocar-senha', { atual: at.value, nova: nv.value }); await window.sigma.login.limpar(); toast('Senha alterada.', 'ok'); e.target.reset(); });
    } }, h('h2', {}, 'Minha senha'), campo('Senha atual', at), campo('Nova senha', nv), campo('Repita a nova senha', nv2), h('div', {}, h('button', { class: 'btn', type: 'submit' }, 'Alterar senha')))];

    const ABAS = [['geral', 'Geral', geral], ['empresa', 'Empresa e impressão', empresaAba], ['negocio', 'Negócio', negocio], ['aparencia', 'Aparência', aparencia], ['dados', 'Dados e backup', dados], ['conta', 'Conta', conta]];
    const paineis = ABAS.map(([id, , conteudo]) => { const p = painelAba(...conteudo); p.hidden = id !== 'geral'; return p; });
    const barra = h('div', { class: 'abas' });
    const pintarAbas = (ativa) => barra.replaceChildren(...ABAS.map(([id, t], i) => h('button', { type: 'button', class: id === ativa ? 'ativa' : '', onclick: () => { paineis.forEach((p, k) => { p.hidden = k !== i; }); animar(paineis[i]); pintarAbas(id); } }, t)));
    pintarAbas('geral');
    raiz.append(cabecalho('Configurações', 'Dados, empresa, impressão, cores, backup e conta.'), h('div', { class: 'sub-abas' }, barra), ...paineis);
  }
};

Telas.usuarios = {
  titulo: 'Usuários',
  async montar(raiz) {
    const lista = h('div', { class: 'lista-flex' });
    async function carregar() {
      const linhas = await chamar('usuarios:listar');
      lista.replaceChildren(tabela({ linhas, classeLinha: u => u.ativo ? '' : 'cancelada', colunas: [
        { t: 'Usuário', f: u => h('b', {}, u.usuario) }, { t: 'Nome', k: 'nome' },
        { t: 'Perfil', f: u => u.perfil === 'admin' ? chip('Administrador', 'ok') : chip('Operador') },
        { t: 'Situação', f: u => u.ativo ? 'Ativo' : 'Inativo' }, { t: 'Criado em', f: u => dataBR(u.criado_em) },
        { t: '', cls: 'acoes', f: u => h('button', { class: 'btn sec mini', onclick: () => editar(u) }, 'Editar') }] }));
    }
    async function editar(u) {
      const novo = !u; u = u || { perfil: 'operador', ativo: 1 };
      const us = entrada('text', { value: u.usuario || '', required: true, maxlength: 60 }), nome = entrada('text', { value: u.nome || '', required: true, maxlength: 120 });
      const perfil = seletor([['operador', 'Operador — vende, compra, produz e lança'], ['admin', 'Administrador — também cancela, restaura backup e gerencia usuários']], u.perfil);
      const senha = entrada('password', { minlength: 6, required: novo, autocomplete: 'new-password' });
      const ativo = entrada('checkbox'); ativo.checked = !!u.ativo;
      const ok = await modal({ titulo: novo ? 'Novo usuário' : `Editar ${u.usuario}`, salvar: novo ? 'Cadastrar' : 'Salvar',
        corpo: h('div', { class: 'modal-corpo', style: 'padding:0' }, h('div', { class: 'linha-campos dois' }, campo('Usuário de login', us), campo('Nome', nome)), campo('Perfil', perfil),
          campo(novo ? 'Senha' : 'Nova senha', senha, novo ? 'Mínimo de 6 caracteres' : 'Deixe vazio para manter a atual'),
          novo ? null : h('label', { class: 'marcar' }, ativo, 'Usuário ativo')),
        aoSalvar: () => chamar('usuarios:salvar', { id: u.id, usuario: us.value, nome: nome.value, perfil: perfil.value, senha: senha.value, ativo: novo ? 1 : ativo.checked ? 1 : 0 }) });
      if (ok) { toast('Usuário salvo.', 'ok'); carregar(); }
    }
    raiz.append(cabecalho('Usuários', 'Quem pode entrar no sistema e com qual perfil.', h('button', { class: 'btn', onclick: () => editar(null) }, '+ Novo usuário')), lista);
    raiz.refrescar = carregar;
    await carregar();
  }
};
