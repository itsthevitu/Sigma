const { app, BrowserWindow, Menu, ipcMain, dialog, shell, nativeTheme, net, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');

if (!app.isPackaged) {
  try { require('electron-reloader')(module, { ignore: ['build_temp', 'setup', 'node_modules', '.git', 'backup'] }); } catch (_) {}
}

const db = require('./src/db');
const servicos = require('./src/servicos');

const NOME_APP = 'Sigma';
let win = null;
let conexaoInicial = Promise.resolve();

// Só uma janela: abrir de novo apenas traz a que já está aberta para a frente
const instanciaUnica = app.requestSingleInstanceLock();
if (!instanciaUnica) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

// =====================================================================
// ATUALIZAÇÃO PELO GITHUB (Releases)
// ---------------------------------------------------------------------
// Ao abrir, o Sigma consulta a última Release do repositório. Se a versão publicada for maior
// que a instalada, oferece baixar o instalador (.exe anexado à Release) e instalar.
//   Repositório: GITHUB_REPO=dono/repositorio no .env (ou o campo "repository" do package.json)
//   Repositório privado (opcional): GITHUB_TOKEN no .env, com permissão de leitura em "Contents"
// A tag da Release deve conter a versão (ex.: v1.2.0) e o .exe deve ser anexado a ela.
// =====================================================================
function compararVersoes(v1, v2) {
  const p1 = String(v1).split('.').map(Number), p2 = String(v2).split('.').map(Number);
  for (let i = 0; i < Math.max(p1.length, p2.length); i++) {
    const a = p1[i] || 0, b = p2[i] || 0;
    if (a > b) return 1;
    if (a < b) return -1;
  }
  return 0;
}
const ehInstalador = nome => { const n = String(nome).toLowerCase(); return n.endsWith('.exe') && !n.includes('blockmap') && !n.includes('unpacked'); };
const extrairVersao = nome => { const m = String(nome).match(/(\d+\.\d+\.\d+)/); return m ? m[1] : null; };

function repositorioGithub() {
  let repo = String(db.cfg().GITHUB_REPO || '').trim();
  if (!repo) {
    try {
      const r = require('./package.json').repository;
      const url = typeof r === 'string' ? r : (r && r.url) || '';
      const m = /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?$/.exec(url);
      repo = m ? m[1] : url;
    } catch (_) {}
  }
  return /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : '';
}

function cabecalhosGithub(extra = {}) {
  const h = { 'User-Agent': 'Sigma-Atualizador', 'X-GitHub-Api-Version': '2022-11-28', ...extra };
  const token = String(db.cfg().GITHUB_TOKEN || '').trim();
  if (token) h.Authorization = 'Bearer ' + token;
  return h;
}

// devolve { versao, nome, notas, asset } da última Release publicada, ou null se não houver nenhuma
async function buscarUltimaRelease(repo) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const resp = await net.fetch(`https://api.github.com/repos/${repo}/releases/latest`, { headers: cabecalhosGithub({ Accept: 'application/vnd.github+json' }), signal: ctrl.signal });
    if (resp.status === 404) return null;
    if (!resp.ok) throw new Error('O GitHub respondeu com erro ' + resp.status);
    const rel = await resp.json();
    const asset = (rel.assets || []).find(a => ehInstalador(a.name));
    return { versao: extrairVersao(rel.tag_name || '') || extrairVersao(rel.name || ''), nome: rel.name || rel.tag_name, notas: String(rel.body || ''), asset };
  } finally { clearTimeout(timer); }
}

// Instalar em "Arquivos de Programas" apaga a pasta do programa: o .env (conexão MySQL) é guardado
// numa pasta temporária antes de atualizar e devolvido quando a nova versão abrir.
// Os dados e backups ficam na pasta do usuário e não são tocados.
const pastaDoPrograma = () => app.isPackaged ? path.dirname(app.getPath('exe')) : __dirname;
const pastaGuardados = () => path.join(app.getPath('temp'), 'SigmaGuardados');

function guardarAntesDeAtualizar() {
  try {
    const destino = pastaGuardados();
    fs.rmSync(destino, { recursive: true, force: true });
    fs.mkdirSync(destino, { recursive: true });
    const env = db.caminhoEnv();
    if (fs.existsSync(env)) fs.copyFileSync(env, path.join(destino, '.env'));
  } catch (e) { console.error('Não foi possível guardar a configuração:', e.message); }
}

function devolverAposAtualizar() {
  try {
    const guardado = pastaGuardados();
    if (!fs.existsSync(guardado)) return;
    const env = path.join(guardado, '.env');
    if (fs.existsSync(env) && !fs.existsSync(db.caminhoEnv())) fs.copyFileSync(env, db.caminhoEnv());
    fs.rmSync(guardado, { recursive: true, force: true });
  } catch (e) { console.error('Não foi possível devolver a configuração:', e.message); }
}

function enviar(canal, dados) { try { win && win.webContents.send(canal, dados); } catch (_) {} }

function enviarProgresso(dados) {
  enviar('atualizacao:progresso', dados);
  try {
    if (dados.fase === 'abrindo') win.setProgressBar(1);
    else win.setProgressBar(dados.total ? Math.min(1, dados.recebido / dados.total) : 2); // 2 = indeterminado
  } catch (_) {}
}

function criarContador(fase, total) {
  let recebido = 0, ultimo = 0;
  return new Transform({
    transform(chunk, _enc, cb) {
      recebido += chunk.length;
      const agora = Date.now();
      if (agora - ultimo > 120) { ultimo = agora; enviarProgresso({ fase, recebido, total }); }
      cb(null, chunk);
    },
    flush(cb) { enviarProgresso({ fase, recebido, total: total || recebido }); cb(); }
  });
}

function destinoTemporario(arquivo) {
  const pasta = path.join(app.getPath('temp'), 'SigmaAtualizacao');
  fs.mkdirSync(pasta, { recursive: true });
  return path.join(pasta, arquivo.replace(/[\\/:*?"<>|]/g, '_'));
}

async function baixarInstalador(asset) {
  const destino = destinoTemporario(asset.name);
  const token = String(db.cfg().GITHUB_TOKEN || '').trim();
  // repositório privado: baixa pela API (exige o cabeçalho octet-stream); público: link direto
  const resp = token
    ? await net.fetch(asset.url, { headers: cabecalhosGithub({ Accept: 'application/octet-stream' }) })
    : await net.fetch(asset.browser_download_url, { headers: { 'User-Agent': 'Sigma-Atualizador' } });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const total = Number(resp.headers.get('content-length')) || Number(asset.size) || 0;
  await pipeline(Readable.fromWeb(resp.body), criarContador('baixando', total), fs.createWriteStream(destino));
  return destino;
}

let verificando = false;
// manual = true: o usuário pediu em Configurações; devolve o resultado em vez de ficar em silêncio
async function verificarAtualizacoes(manual = false) {
  if (verificando) return { estado: 'ocupado' };
  verificando = true;
  try {
    const versaoAtual = app.getVersion();
    const repo = repositorioGithub();
    if (!repo) return { estado: 'sem-repo', versaoAtual };

    let rel;
    try { rel = await buscarUltimaRelease(repo); }
    catch (erro) { console.error('[Atualização]', erro.message); return { estado: 'erro', mensagem: erro.message }; }
    if (!rel || !rel.versao || !rel.asset || compareVersoesSeguro(rel.versao, versaoAtual) <= 0) return { estado: 'atualizado', versaoAtual };

    const resp = await dialog.showMessageBox(win, {
      type: 'info', title: 'Nova versão disponível',
      message: `A versão ${rel.versao} do ${NOME_APP} está disponível.\nSua versão atual é ${versaoAtual}.`,
      detail: (rel.notas ? rel.notas.slice(0, 500) + '\n\n' : '') + 'Deseja baixar e instalar agora? O programa será fechado para atualizar.',
      buttons: ['Atualizar agora', 'Mais tarde'], defaultId: 0, cancelId: 1
    });
    if (resp.response !== 0) return { estado: 'adiada', versao: rel.versao };

    enviar('atualizacao:iniciando');
    try {
      const caminho = await baixarInstalador(rel.asset);
      enviarProgresso({ fase: 'abrindo' });
      guardarAntesDeAtualizar();
      const erroAbrir = await shell.openPath(caminho);
      if (erroAbrir) throw new Error(erroAbrir);
      app.quit();
      return { estado: 'instalando', versao: rel.versao };
    } catch (err) {
      console.error('Erro ao baixar atualização:', err);
      try { win.setProgressBar(-1); } catch (_) {}
      enviar('atualizacao:erro');
      dialog.showErrorBox('Erro', 'Não foi possível baixar ou iniciar o instalador da atualização.');
      return { estado: 'erro', mensagem: err.message };
    }
  } catch (erro) {
    console.error('Erro ao verificar atualizações:', erro.message);
    return { estado: 'erro', mensagem: erro.message };
  } finally {
    verificando = false;
  }
}
const compareVersoesSeguro = (a, b) => compararVersoes(a, b);

// =====================================================================
// JANELA (barra de título desenhada pelo próprio programa)
// =====================================================================
function criarJanela() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 1024, minHeight: 640,
    frame: false,                    // sem barra do Windows: a barra de título faz parte da página
    backgroundColor: '#0b3b3b',
    show: false,
    title: NOME_APP,
    icon: path.join(__dirname, 'assets', 'icone.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.once('ready-to-show', () => { win.maximize(); win.show(); }); // sempre abre maximizado
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());

  win.on('maximize', () => enviar('janela:estado', true));
  win.on('unmaximize', () => enviar('janela:estado', false));
  win.webContents.once('did-finish-load', () => { verificarAtualizacoes(false); });
}

ipcMain.on('janela:minimizar', () => win?.minimize());
ipcMain.on('janela:maximizar', () => { if (!win) return; win.isMaximized() ? win.unmaximize() : win.maximize(); });
ipcMain.on('janela:fechar', () => win?.close());
ipcMain.handle('janela:isMax', () => win?.isMaximized() ?? false);
ipcMain.on('tema:mudar', (_, escuro) => { nativeTheme.themeSource = escuro ? 'dark' : 'light'; });

ipcMain.handle('app:info', () => ({ nome: NOME_APP, versao: app.getVersion(), env: db.caminhoEnv(), pasta: pastaDoPrograma(), empacotado: app.isPackaged, repo: repositorioGithub(), dados: app.getPath('userData') }));
ipcMain.handle('atualizacao:verificar', () => verificarAtualizacoes(true));

// ---- dados (todas as operações de negócio passam por aqui)
ipcMain.handle('api', async (_e, canal, dados) => {
  try {
    await conexaoInicial;
    return { ok: true, dados: await servicos.chamar(String(canal), dados) };
  } catch (e) {
    return { ok: false, erro: e && e.message ? e.message : String(e) };
  }
});

// ---- arquivos: janelas do Windows para escolher onde salvar / qual abrir
async function salvarComo(nomeSugerido, filtros) {
  const r = await dialog.showSaveDialog(win, {
    title: 'Salvar arquivo',
    defaultPath: path.join(app.getPath('downloads'), String(nomeSugerido || 'arquivo')),
    filters: filtros
  });
  return r.canceled || !r.filePath ? null : r.filePath;
}

ipcMain.handle('exportar:csv', async (_, nome, conteudo) => {
  const arquivo = await salvarComo(nome, [{ name: 'Planilha CSV', extensions: ['csv'] }]);
  if (!arquivo) return null;
  fs.writeFileSync(arquivo, '\uFEFF' + String(conteudo), 'utf8'); // BOM: o Excel abre os acentos certos
  return arquivo;
});

// Documento HTML em janela oculta: usado para gerar PDF e para imprimir (A4 ou cupom de impressora térmica)
async function abrirHtmlOculto(html) {
  const temp = path.join(app.getPath('temp'), `sigma-doc-${Date.now()}.html`);
  fs.writeFileSync(temp, String(html), 'utf8');
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await w.loadFile(temp);
  const alturaPx = await w.webContents.executeJavaScript('Math.ceil(document.documentElement.scrollHeight)');
  const fechar = () => { try { w.destroy(); } catch (_) {} fs.rm(temp, { force: true }, () => {}); };
  return { w, alturaPx, fechar };
}

ipcMain.handle('exportar:pdf', async (_, nome, html, opc = {}) => {
  const arquivo = await salvarComo(nome, [{ name: 'Documento PDF', extensions: ['pdf'] }]);
  if (!arquivo) return null;
  const { w, alturaPx, fechar } = await abrirHtmlOculto(html);
  try {
    const cupom = Number(opc.larguraMm) > 0;
    const buffer = await w.webContents.printToPDF({
      printBackground: true, landscape: !cupom && /data-paisagem/.test(html),
      pageSize: cupom ? { width: opc.larguraMm / 25.4, height: Math.max(2, alturaPx / 96 + 0.3) } : 'A4',
      margins: cupom ? { top: 0, bottom: 0, left: 0, right: 0 } : { top: 0.4, bottom: 0.4, left: 0.4, right: 0.4 }
    });
    fs.writeFileSync(arquivo, buffer);
    return arquivo;
  } finally { fechar(); }
});

// Imprime direto (abre a janela de impressão do Windows)
ipcMain.handle('imprimir:html', async (_, html, opc = {}) => {
  const { w, alturaPx, fechar } = await abrirHtmlOculto(html);
  const cupom = Number(opc.larguraMm) > 0;
  try {
    return await new Promise(resolve => w.webContents.print({
      silent: false, printBackground: true, margins: { marginType: cupom ? 'none' : 'default' },
      pageSize: cupom ? { width: Math.round(opc.larguraMm * 1000), height: Math.round((alturaPx / 96 + 0.3) * 25400) } : 'A4'
    }, (ok, motivo) => resolve({ ok, motivo })));
  } finally { fechar(); }
});

ipcMain.handle('dialogo:pasta', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Escolher pasta', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

// "Salvar login": usuário e senha guardados no computador, a senha criptografada pelo Windows
ipcMain.handle('login:salvar', (_, usuario, senha) => {
  let cifrada = null;
  try { if (safeStorage.isEncryptionAvailable()) cifrada = safeStorage.encryptString(String(senha)).toString('base64'); } catch (_) {}
  db.gravarPref({ login: { usuario: String(usuario), senha: cifrada } });
  return !!cifrada;
});
ipcMain.handle('login:ler', () => {
  const l = db.lerPref().login;
  if (!l || !l.usuario) return null;
  let senha = '';
  try { if (l.senha) senha = safeStorage.decryptString(Buffer.from(l.senha, 'base64')); } catch (_) {}
  return { usuario: l.usuario, senha };
});
ipcMain.handle('login:limpar', () => { db.gravarPref({ login: null }); return true; });

ipcMain.handle('backup:escolher-arquivo', async () => {
  const pasta = db.pastaBackup();
  const r = await dialog.showOpenDialog(win, {
    title: 'Escolher arquivo de backup',
    defaultPath: fs.existsSync(pasta) ? pasta : undefined,
    filters: [{ name: 'Backup do Sigma', extensions: ['db', 'sql'] }],
    properties: ['openFile']
  });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

ipcMain.on('arquivo:mostrar', (_, caminho) => { if (typeof caminho === 'string' && fs.existsSync(caminho)) shell.showItemInFolder(caminho); });

// ---------------------------------------------------------------------
if (instanciaUnica) {
  app.whenReady().then(() => {
    devolverAposAtualizar();
    conexaoInicial = db.conectar().catch(e => console.error('Banco:', e.message));
    criarJanela();
  });
}
app.on('window-all-closed', () => { db.desconectar().finally(() => app.quit()); });
