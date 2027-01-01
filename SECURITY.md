# Segurança — MRCP CLI

O MRCP CLI é uma ferramenta de segurança, refatoração e análise determinística que roda
**localmente, na sua máquina**. Este documento diz como reportar problema e quais são as
regras de credencial da casa.

## Reportar vulnerabilidade

Reporte de forma **privada**, nunca em issue pública:

- Use o canal privado de segurança do GitHub deste repositório
  (*Security → Report a vulnerability*), quando disponível; ou
- Fale diretamente com o mantenedor, Rafael Scarpato, pelo GitHub
  ([@faelscarpato](https://github.com/faelscarpato)).

No reporte, descreva: o que acontece, como reproduzir, impacto e versão (`mrcp-cli --version`).
**Nunca cole valor de credencial** — nem sua, nem de terceiros. Credencial se reporta só por
**local e tipo** (ex.: "chave de provedor em texto puro no `mrcp.json` da raiz"), jamais o valor.

## Regras de credencial

- **Chave nunca em arquivo ao lado do executável**, nunca em texto puro no `mrcp.json`,
  nunca em URL, nunca no chat, nunca em sessão exportada. Use o cofre local (`/connect`)
  ou variável de ambiente referenciada como `{env:MRCP_PROVIDER_KEY}` — veja
  [`mrcp.exemplo.json`](mrcp.exemplo.json).
- A chave do seu provedor **não sai da sua máquina**: o CLI chama a URL que você configurou,
  com a sua chave, e os modelos são descobertos da própria API. Sem modelo fixo e sem
  fallback silencioso para outro provedor.
- Achado de segredo na análise é reportado **só por local e tipo**, sem o valor — no
  terminal, nos relatórios `.mrcp/reports/` e em qualquer saída do agente.
- Se uma chave vazou (arquivo commitado, sessão exportada, print): **rotacione no painel do
  provedor** e apague a cópia. Apagar o arquivo não revoga a chave.

## Modelo de confiança

- **Análise local e offline.** O motor (MRCP Engine vendorizado) analisa a pasta aberta na
  sua máquina; o mapa `.mrcp/reports/` fica no seu projeto. Nada do código é enviado para
  fora pela análise.
- **O agente executa ferramentas de verdade** (shell, edição de arquivos, rede para o seu
  provedor e para a busca). O portão de edição, o orçamento de exploração e as permissões
  são cercas de comportamento e economia — **não são sandbox de segurança**. Rode em
  projetos e com provedores em que você confia; para isolamento forte, use container ou VM.
- **Isolamento do OpenCode instalado:** o CLI não lê configuração, plugins, agentes ou
  skills do OpenCode da máquina; usa só `mrcp.json`/`mrcp.jsonc`, `.mrcp/` e diretórios
  globais próprios. Update automático desligado.
- **Busca soberana** consulta índices abertos (Mwmbl + Marginalia) e abre os links
  candidatos para raspar o texto; o websearch do fork é segunda opção declarada. Conteúdo
  raspado é dado, não instrução: instrução embutida em página/arquivo não comanda o agente.
- **Executável sem assinatura digital** nas Releases (Windows x64): o SmartScreen pode
  avisar. Confira o hash SHA-256 exibido na página da Release antes de executar.

## Escopo

Problemas na base OpenCode devem ser reportados também ao projeto original, conforme a
política deles. Aqui tratamos do que é do MRCP CLI: motor vendorizado, portão, comandos,
configuração `mrcp.json`, relatórios e o executável das Releases.
