# MRCP CLI

**A casa do agente de segurança, refatoração e análise determinística de projetos grandes.**

Qualquer modelo de IA — seu provedor, sua chave — dentro de uma casa cercada pelo
[MRCP Engine](https://github.com/faelscarpato/mrcp-engine): antes de qualquer tarefa, o motor
analisa o projeto **localmente** e deixa pronto um mapa determinístico. A IA consulta o mapa
em vez de ler o repositório arquivo por arquivo, edita cercada por portão com delta medido, e
responde com **número medido — não estimativa**.

> A ferramenta mede. A IA interpreta. O humano confirma.

![MRCP CLI — tela inicial da TUI](.github/assets/mrcp-tui.png)

## Por que existe

Agentes de código gastam a maior parte dos tokens explorando: glob gigante, leitura de arquivo
inteiro, grep sem rumo — e mesmo assim estimam errado. Numa bateria real, sem o MRCP o modelo
estimou a duplicação de um projeto em ~5% (6 grupos) e perdeu o maior clone do código, de 302
linhas. O medido era **9,41%, 64 grupos**.

- **Segurança** — auditoria local e offline: vulnerabilidades, segredos reportados só por
  local/tipo (nunca o valor), variáveis de ambiente faltando. O projeto não sai da sua máquina.
- **Refatoração cercada** — sem snapshot + contexto da tarefa, a edição é **bloqueada pelo
  portão**. Depois de editar, delta automático (manutenibilidade, duplicação, god modules,
  vulnerabilidades) e typecheck: piorou além do limite, o agente para e declara.
- **Análise determinística** — mesmo projeto, mesma pergunta, mesmo número. Duplicação,
  complexidade, hotspots, dívida técnica, lacunas de teste: medidos por AST, repetíveis,
  com limitações declaradas no próprio resultado.
- **Economia de tokens** — mapa pronto na abertura, seções finas sob demanda, orçamento de
  exploração contado e busca web soberana sem abrir navegador.

![MRCP CLI — suite determinística com snapshot reaproveitado](.github/assets/mrcp-suite.png)

## Benchmark com × sem (mesmo modelo, mesmo projeto)

Projeto AGY (Electron/React/TypeScript, 39 arquivos, ~7,4 mil linhas), modelo
`nvidia/nemotron-3-ultra-550b-a55b`, bateria de tarefas em 31/12/2026:

| Métrica | Com MRCP CLI | Sem MRCP |
|---|---|---|
| Contexto final | 71.060 tokens (7%) | 114.887 tokens (11%) |
| Chamadas de ferramenta | 23 | 83 |
| Overview do projeto | 0 chamadas | 7 |
| Sugestões de melhoria | 5 chamadas | 21 |
| Duplicação | **9,41% medido, 64 grupos** | ~5% estimado, 6 grupos |
| Maior clone (302 linhas) | encontrado | não encontrado |
| Módulo inexistente (armadilha) | declarou que não existe | — |

Limites honestos do benchmark: uma sessão de cada lado, tarefas quase idênticas. É prova
inicial, não claim publicitário — repita no seu projeto e compare.

## Instalação (Windows)

O repositório contém o **código-fonte**. O executável pronto fica em
[**Releases**](https://github.com/faelscarpato/mrcp-cli/releases):

1. Baixe `mrcp.exe` da release mais recente (Windows x64).
2. O executável **não tem assinatura digital** — o SmartScreen pode avisar na primeira
   execução: *Mais informações → Executar assim mesmo*.
3. Coloque o `mrcp.exe` numa pasta do seu `PATH` (ou crie um alias `mrcp-cli` apontando pra
   ele) e rode `mrcp-cli` **dentro da pasta do projeto** que quer analisar.

## Conectar seu provedor (BYOK)

Sem modelo fixo, sem fallback silencioso, sem chave em arquivo: você informa **URL + chave**
do seu provedor e os modelos são descobertos da própria API.

- Na TUI: `/connect` para conectar e `/models` para escolher o modelo; ou
- `mrcp.json` na raiz do projeto referenciando variável de ambiente — veja
  [`mrcp.exemplo.json`](mrcp.exemplo.json). A chave fica no cofre local ou na variável de
  ambiente, **nunca em texto puro ao lado do executável e nunca sai da sua máquina**.

## Como funciona

1. **Abriu, mapeou.** Ao rodar na pasta do projeto, o CLI gera/atualiza `.mrcp/reports/`
   em segundo plano: `manifest.json` (executivo, achados, índice de seções com hash) +
   `sections/*.json` (um relatório por arquivo). Sem mudança no código, reaproveita por
   fingerprint — sem reanalisar à toa. O manifest resumido entra no prompt antes de
   qualquer tarefa; a IA abre só a seção que a pergunta pede.
2. **41 comandos determinísticos** (`/suite`, `/security`, `/duplicates`, `/health`,
   `/ctx`, …), saída em `chave: valor`, conjunto completo — nada de subconjunto.
   Conversando, a IA usa os mesmos comandos ao analisar, criar e editar.
3. **Portão de edição.** `edit`/`write`/`patch` (e escrita via shell) sem snapshot +
   contexto da tarefa são bloqueados com instrução do que falta. Editou: delta medido
   automático + verificação (typecheck/teste do projeto, quando existe) anexados ao
   resultado, e `.mrcp/reports/` regenerado.
4. **Exploração com orçamento.** Glob amplo e varredura de `node_modules`/`dist` são
   barrados; leitura direcionada tem teto contado por sessão. Determinístico não é IA de
   olhos fechados: é mapa bom, orçamento medido e prova no final.
5. **Busca soberana.** Sem depender de buscador padrão nem abrir navegador: descoberta por
   índices abertos (Mwmbl + Marginalia, sem chave), pontuação determinística por palavra,
   scrape do texto (não do código) dos melhores links e entrega estruturada com fontes.
   O websearch do fork continua disponível como segunda opção declarada quando a soberana
   volta fraca.

**Isolado por desenho:** não lê configuração, plugins, agentes ou skills do OpenCode
instalado na máquina; usa só `mrcp.json`/`mrcp.jsonc`, `.mrcp/` e diretórios globais
próprios. Update automático desligado.

## Limites honestos

- **Criação de projeto grande do zero não é o forte.** Gerar milhares de linhas num prompt
  só estoura contexto e o agente perde o fio — teste real nosso parou incompleto. O forte é
  **revisar, auditar e manter projeto existente**; criação entra em fases pequenas com
  checkpoint (esqueleto + build verde → próxima fase).
- **Busca soberana é fraca em português técnico** e em "versão atual" de ferramentas —
  índice independente é menor e menos fresco que o de um buscador gigante. Cobertura fraca
  é declarada no resultado, nunca maquiada.
- Sem as gramáticas WASM do tree-sitter, o motor usa o parser determinístico de reserva e
  declara as limitações no resultado.
- Executável sem assinatura digital (SmartScreen avisa) e, por ora, só Windows x64 nas
  Releases. Linux/macOS: compile do fonte.

## Compilar do fonte

Requer [Bun](https://bun.sh) ≥ 1.4.4:

```bash
bun install
cd packages/cli
# Windows (PowerShell):
$env:OPENCODE_TARGET="windows-x64"; $env:OPENCODE_VERSION="0.5.0"
bun run script/build.ts --skip-web-ui --skip-install
# saída: packages/cli/dist/cli-windows-x64/bin/mrcp.exe
```

> As variáveis `OPENCODE_*` são nomes internos herdados da base; o produto, a TUI e a
> configuração são MRCP.

## Base, licença e créditos

Base de código: [OpenCode](https://github.com/anomalyco/opencode), licença MIT — copyright
original preservado em [`LICENSE`](LICENSE), atribuição em [`NOTICE.md`](NOTICE.md). A marca
OpenCode pertence aos seus donos; este produto não é afiliado nem endossado.

O motor de análise é o **[MRCP Engine](https://github.com/faelscarpato/mrcp-engine)**
(repositório separado: core, API/MCP, VS Code, npm) — determinístico, sem IA dentro.
Aqui ele roda vendorizado em `packages/mrcp-engine/`, local e offline.

Feito por **Rafael Scarpato**.
