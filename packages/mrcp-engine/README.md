# @mrcp/engine (vendorizado)

Copia do `packages/core` do MRCP Engine 2.11.0 (90 arquivos .ts, testes fora),
para o MRCP CLI analisar a pasta aberta localmente, sem MCP remoto.
Adaptacao unica nesta copia: `MRCP_ENGINE_NO_REPORTS=1` desliga a gravacao
automatica de relatorios no cwd (o CLI nao polui o projeto do usuario).
Gramaticas WASM do tree-sitter sao opcionais; sem elas o motor usa o parser
deterministico de reserva e declara limitacoes no resultado.
