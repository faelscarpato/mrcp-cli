# MRCP CLI

**A casa do agente de segurança, refatoração e análise determinística de projetos grandes.**

O MRCP CLI coloca qualquer modelo de IA (seu provedor, sua chave) dentro de uma casa cercada pelo MRCP Engine: antes de qualquer tarefa, o motor analisa o projeto localmente e deixa pronto um mapa determinístico (`.mrcp/reports/` — manifest + seções). A IA consulta o mapa em vez de ler o repositório arquivo por arquivo, edita cercada por portão com delta medido, e responde com número medido — não estimativa.

## Por que existe

Agentes de código gastam a maior parte dos tokens explorando: glob, leitura de arquivo inteiro, grep sem rumo — e mesmo assim estimam errado. O MRCP inverte: **a ferramenta mede, a IA interpreta.**

- **Segurança**: auditoria local e offline do código (vulnerabilidades, segredos por local/tipo, env faltando), sem mandar o projeto para fora.
- **Refatoração cercada**: sem snapshot + contexto a edição é bloqueada; depois de editar, delta automático (MI, duplicação, god modules, vulnerabilidades) e typecheck.
- **Análise determinística**: mesmo projeto, mesma pergunta, mesmo número. Duplicação, complexidade, hotspots, dívida, testes — medidos por AST, repetíveis.
- **Economia de tokens**: mapa pronto na abertura, seções finas sob demanda, orçamento de exploração, busca soberana sem navegador.

## Benchmark com × sem (mesmo modelo, mesmo projeto)

Projeto AGY (Electron/React/TS), modelo `nvidia/nemotron-3-ultra-550b-a55b`, 31/12/2026:

| Métrica | Com MRCP CLI | Sem MRCP |
|---|---|---|
| Contexto final | 71.060 tokens (7%) | 114.887 tokens (11%) |
| Chamadas de ferramenta | 23 | 83 |
| Overview do projeto | 0 chamadas | 7 |
| Sugestões de melhoria | 5 chamadas | 21 |
| Duplicação | **9,41% medido, 64 grupos** | ~5% estimado, 6 grupos |
| Maior clone (302 linhas) | encontrado | não encontrado |

Limites honestos: uma sessão de cada lado; criação de projeto grande do zero não é o forte — o forte é revisar, auditar e manter projeto existente. Criação entra em fases pequenas com checkpoint.

## Como funciona

1. Abra `mrcp-cli` na pasta do projeto. Ele gera/atualiza `.mrcp/reports/` em segundo plano (reaproveita por hash se nada mudou) e injeta o manifest no prompt.
2. Conecte seu provedor: URL + chave (BYOK), modelos descobertos da API, sem modelo fixo, sem fallback silencioso. A chave fica só na sua máquina.
3. Use os 41 comandos (`/suite`, `/security`, `/duplicates`, `/health`, …) em formato `chave: valor`, ou converse: a IA usa os comandos do MRCP ao analisar, criar e editar.

Isolado por desenho: não lê config/plugins do OpenCode instalado; usa só `mrcp.json`/`mrcp.jsonc`, `.mrcp/` e diretórios globais próprios.

## Instalação

O repositório contém o código-fonte. Executáveis prontos serão publicados em **Releases**. Para compilar: Bun ≥ 1.4.4, `bun install`, depois o script de build em `packages/cli`.

## Base e licença

Base de código: [OpenCode](https://github.com/anomalyco/opencode), licença MIT — copyright original preservado em `LICENSE`, atribuição em `NOTICE.md`. A marca OpenCode pertence aos seus donos; este produto não é afiliado. O motor de análise é o MRCP Engine (repositório separado).

Feito por Rafael Scarpato.
