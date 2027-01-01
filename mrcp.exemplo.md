# Provedor no MRCP CLI (BYOK)

- nome: a chave em `provider` (ex.: `meu-provedor`)
- URL: `options.baseURL` do seu provedor
- chave: NUNCA em texto no arquivo e nunca ao lado do executavel.
  Caminho preferido: `/connect` na TUI (cofre de credenciais do CLI).
  Alternativa: variavel de ambiente `MRCP_PROVIDER_KEY`, que o
  `mrcp.exemplo.json` apenas referencia com `{env:MRCP_PROVIDER_KEY}`.
- modelos: descobertos da API do provedor; `models: {}` sem modelo fixo
- sem fallback silencioso para outro provedor; chave nunca na URL
- config do projeto: `mrcp.json` / `.mrcp/`; nao existe `~/.config/opencode` no MRCP
