# Sigma

Sistema de gestão: vendas, estoque, produção, compras, clientes e financeiro.
Feito com Electron. Os dados ficam **neste computador** ou em um **banco MySQL** (você escolhe na tela de entrada).

## Rodar em desenvolvimento
1. `npm install`
2. `npm start`
3. No primeiro acesso, escolha onde guardar os dados, crie seu usuário e escolha o ramo do negócio.

## Onde os dados ficam
- **Neste computador:** arquivo `sigma.db` em `%APPDATA%\sigma\dados`. Não precisa instalar nada.
- **Banco de dados (MySQL):** copie `.env.example` para `.env` e preencha `DB_*` (ou use a tela de conexão do programa).
- Cada lugar tem seus próprios dados; trocar de um para o outro não copia nada.
- Backups: Configurações → Backup (ficam em `%APPDATA%\sigma\backup`).

## Gerar o instalador
`npm run build` → cria `build_temp/Sigma-Setup-X.Y.Z.exe` (instala em Arquivos de Programas, para todos os usuários) e copia para `setup/`.

## Atualização pelo GitHub (Releases)
O Sigma consulta a última **Release** do repositório ao abrir e oferece instalar se houver versão maior.
1. Em `package.json`, troque `repository.url` pelo seu repositório (ou coloque `GITHUB_REPO=dono/repositorio` no `.env`).
2. Para publicar: aumente `version` no `package.json` (ex.: `1.1.0`) → `npm run build`.
3. No GitHub: **Releases → Draft a new release**, tag `v1.1.0`, anexe `setup/Sigma-Setup-1.1.0.exe` e publique.
4. Repositório privado: crie um token com leitura em *Contents* e coloque `GITHUB_TOKEN` no `.env`.

O `.env` é preservado durante a atualização; os dados e backups não são tocados.

## Ramos
Personalizados, loja de roupas, perfumaria, mercado e outro. O ramo define os campos extras dos produtos e das vendas
e se o negócio produz o que vende (matéria-prima, receita e "Produzir"). Dá para mudar em Configurações.

## Entrada no sistema
1. **Login:** usuário e senha, com a opção "Salvar login neste computador" (a senha é guardada criptografada pelo Windows). O botão **Configuração** (canto inferior direito) permite escolher onde guardar os dados (neste computador ou MySQL).
2. **Primeiro acesso:** nome, empresa, usuário, senha e ramo → depois a pergunta de onde guardar os dados.

## Comprovante de venda
Depois de registrar uma venda: **Imprimir**, **Salvar PDF** ou **Copiar para WhatsApp**. Em Configurações → *Empresa e impressão* ficam os dados da empresa e o modelo padrão: A4 completo, cupom 80 mm ou cupom 58 mm (impressora térmica).

## Exportar em DBF
Configurações → *Dados e backup* → **Exportar backup em .DBF**: gera um arquivo .dbf por tabela (as senhas não são exportadas).

## Balanço, códigos e entregas
- **Balanço** (menu Estoque): começa zerado; informe produto por produto a quantidade que tem hoje e o custo, e salve no final. Só os produtos da lista são ajustados.
- **Códigos automáticos** começam em 01. Na venda, no balanço e nas buscas, digitar `1` e Enter acha o produto `01`.
- **Entregas:** vendas com data de entrega perguntam se já foram pagas. Se não, entram em Contas a receber (vencimento na entrega) e aparecem em "Entregas a fazer" na tela inicial até serem marcadas como entregues.

## Logo
- **Logo da empresa:** Configurações → *Empresa e impressão* → *Logo da empresa*. Escolha a imagem e marque onde aparece: tela de login, topo do menu, tela inicial e comprovante de venda.
- **Logo do Sigma:** Configurações → *Aparência* → *Logo do Sigma*: cor do Σ e do fundo (o ícone do programa no Windows não muda).
- Nos gráficos de colunas do dashboard e da tela inicial o valor aparece ao lado de cada barra.
