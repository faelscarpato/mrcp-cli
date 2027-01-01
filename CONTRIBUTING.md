# Contribuindo com o MRCP CLI

O MRCP CLI é a casa do agente de segurança, refatoração e análise determinística de projetos
grandes, construída sobre a base OpenCode (MIT) com o motor MRCP Engine vendorizado. Antes de
contribuir, entenda as regras da casa — elas são o produto.

## Regras inegociáveis

1. **Evolução só por inclusão.** Nunca apague, refatore ou deduplique código existente —
   nem o nosso, nem o da base. Código duplicado aqui é intencional: módulos parecidos
   respondem a chamadores diferentes, e "limpar" já quebrou tudo uma vez. O detector de
   duplicação **mede**; ele não autoriza limpeza.
2. **Determinístico, sem IA dentro do motor.** Análise é matemática e AST: mesmo projeto,
   mesma pergunta, mesmo número. Nada de estimativa disfarçada de medição, telemetria
   inventada ou número sem base/unidade/método. Limitação se declara no resultado.
3. **Conjunto completo, nunca subconjunto.** Os 41 comandos BYOK andam juntos, em formato
   `chave: valor`, sem dashboard. Não reduza comandos, campos ou saída "pra simplificar".
4. **Isolamento total.** O CLI não lê configuração, plugins, agentes ou skills do OpenCode
   instalado; só `mrcp.json`/`mrcp.jsonc`, `.mrcp/` e diretórios globais próprios.
   Nada de "opencode" na tela do usuário — resíduo interno herdado se corrige por inclusão.
5. **Provedor do usuário, sem modelo fixo.** URL + chave de quem usa, modelos descobertos
   da API, sem fallback silencioso. Chave nunca em URL, nunca em arquivo ao lado do
   executável, nunca no chat, nunca sai da máquina.
6. **Credencial exposta só por local e tipo.** Em issue, PR, log ou relatório: onde está e
   de que tipo é — **jamais o valor**. Ver [SECURITY.md](SECURITY.md).

## Como propor mudança

- **Comportamento medido antes de correção.** Reproduza com sessão real, registre o que a IA
  fez (chamadas, números, vazamentos) e só então proponha a mudança amarrada na evidência.
  Nada de corrigir no escuro.
- **Explique o desenho antes de construir** quando a mudança afeta estrutura ou intenção:
  mapa `.mrcp/reports/`, portão de edição, delta, orçamento de exploração, busca soberana.
- **Overlay enxuto.** Entregas são só os arquivos necessários, extraídos por cima do projeto
  e recompilados — não o projeto inteiro de novo.
- **Versão alinhada em todas as superfícies** a cada mudança (CLI, motor vendorizado,
  documentação), e **lint completo + testes completos verdes antes de entregar**. Entrega
  sem lint já barrou CI uma vez; não repete.
- **Separe observado, implementado, testado de verdade e não verificado.** Teste sintético
  não é prova de comportamento real na TUI; diga o que só o teste na máquina do usuário prova.

## Ambiente

- [Bun](https://bun.sh) ≥ 1.4.4; `bun install` na raiz.
- Build Windows: em `packages/cli`, `$env:OPENCODE_TARGET="windows-x64"`,
  `$env:OPENCODE_VERSION="<versão>"`, `bun run script/build.ts --skip-web-ui --skip-install`.
  (Os nomes `OPENCODE_*` são internos herdados da base.)
- Cuidado com git: confira `git rev-parse --show-toplevel` antes de qualquer `git add` —
  nunca rode da pasta errada nem da raiz do disco.

## O que provavelmente é aceito

- Correções com evidência de sessão real e teste de comportamento.
- Seções/relatórios novos do motor, comandos novos no conjunto completo, fontes verticais
  determinísticas para a busca soberana.
- Melhorias de documentação que declarem limites em vez de escondê-los.

## O que não entra

- Remoção/refatoração/deduplicação de código existente (regra 1).
- IA dentro do motor, modelo fixo, fallback silencioso, telemetria ou update automático.
- Dependência de buscador padrão ou de navegador para a busca principal.
- Mock/placeholder no lugar de implementação completa.

## Base e licença

Base de código OpenCode, licença MIT — copyright original em [`LICENSE`](LICENSE),
atribuição em [`NOTICE.md`](NOTICE.md). Contribuições ao MRCP CLI são do projeto de
Rafael Scarpato; a marca OpenCode pertence aos seus donos, sem afiliação.
