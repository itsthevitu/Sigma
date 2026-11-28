// Ponte segura entre a página e o processo principal (a página não tem acesso ao Node).
const { contextBridge, ipcRenderer } = require('electron');

const ACOES_JANELA = new Set(['minimizar', 'maximizar', 'fechar']);
const EVENTOS = new Set(['janela:estado', 'atualizacao:progresso', 'atualizacao:iniciando', 'atualizacao:erro']);

contextBridge.exposeInMainWorld('sigma', {
  // Todas as operações de negócio: lança erro com a mensagem em português quando algo dá errado
  chamar: async (canal, dados) => {
    const r = await ipcRenderer.invoke('api', canal, dados);
    if (!r.ok) throw new Error(r.erro);
    return r.dados;
  },
  janela: acao => { if (ACOES_JANELA.has(acao)) ipcRenderer.send('janela:' + acao); },
  janelaMaximizada: () => ipcRenderer.invoke('janela:isMax'),
  ouvir: (canal, cb) => {
    if (!EVENTOS.has(canal)) return;
    ipcRenderer.on(canal, (_e, dados) => cb(dados));
  },
  tema: escuro => ipcRenderer.send('tema:mudar', !!escuro),
  info: () => ipcRenderer.invoke('app:info'),
  verificarAtualizacao: () => ipcRenderer.invoke('atualizacao:verificar'),
  exportarCSV: (nome, conteudo) => ipcRenderer.invoke('exportar:csv', nome, conteudo),
  exportarPDF: (nome, html) => ipcRenderer.invoke('exportar:pdf', nome, html),
  escolherBackup: () => ipcRenderer.invoke('backup:escolher-arquivo'),
  mostrarArquivo: caminho => ipcRenderer.send('arquivo:mostrar', caminho)
});
