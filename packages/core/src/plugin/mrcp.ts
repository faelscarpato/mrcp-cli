export * as MrcpPlugin from "./mrcp.js"

import { define } from "@opencode/plugin/effect/plugin"
import { SystemPart, ToolFailure } from "@opencode/ai/effect"
import { createHash } from "node:crypto"
import { exec } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { Effect, Schema } from "effect"
import { Agent } from "../agent.js"
import { Mcp } from "../mcp/index.js"

/**
 * MRCP CLI layer (inclusion over upstream OpenCode, MIT).
 * Rodada 3: 41 comandos BYOK completos, ferramentas locais de consulta
 * (suite, context pack, impact, types, smart search) e portao deterministico
 * de edicao: sem snapshot+contexto MRCP na sessao, edit/write/patch sao
 * rejeitados no hook execute.before; apos edicao, delta automatico
 * (suite antes x depois) e anexado ao resultado da ferramenta.
 * Rodada 4: ao abrir numa pasta, gera/atualiza .mrcp/reports/ (MRCP Pack:
 * manifest.json + sections/*.json) com o motor local, sem travar a TUI;
 * frescor por fingerprint do projeto + snapshotHash (sem mudanca =
 * reaproveitado, declarado); o manifest resumido entra no prompt de sistema
 * antes de qualquer tarefa; o portao reconhece o snapshot da pasta; o delta
 * pos-edicao atualiza a pasta. .mrcp/ fica fora da propria analise.
 * Rodada 5 (relatorio da bateria de comportamento): secoes finas por
 * relatorio + identidade + documentos no Pack gravado (reports.json segue
 * por compatibilidade), estado do snapshot no prompt, busca soberana
 * primeiro com websearch do fork como segunda opcao declarada (nao
 * desativado), orcamento de exploracao com glob amplo barrado no hook,
 * escrita via shell dentro do portao e verificacao typecheck/teste no
 * delta quando o projeto declara o script.
 */
export const MRCP_CLI_VERSION = "0.5.0"
export const MRCP_ENGINE_VERSION = "2.11.0"
export const MRCP_ENGINE_MCP_URL = "https://mrcp-engine.vercel.app/api/mcp"

const PROMPT_MRCP = `You are the MRCP agent, the default agent of the MRCP CLI (base OpenCode, MIT).
The MRCP Engine is your deterministic measurement layer: measure first, read later, edit inside the gate.

House rules (hard):
- ON OPEN, the CLI already generated .mrcp/reports/ (MRCP Pack: manifest.json + sections/*.json) for the open folder and injected the manifest summary into your system prompt. That folder is your map: consult its sections BEFORE exploring the project. The opening snapshot satisfies the edit gate snapshot; you still call mrcp_local_context (task pack) before creating/editing.
- FIRST ACTION on any creation/edit task: mrcp_local_context (task pack). Call mrcp_local_suite only to refresh the snapshot or when the reports status declares falhou/ausente.
- FORBIDDEN: glob amplo, find, ls -R, recursive listings, anything under node_modules, reading files one by one. Targeted exploration is allowed within budget when the reports/context leave a declared gap: one directed grep/read at a time, never a sweep.
- Before editing existing code, call mrcp_local_impact for the files you will touch. Use mrcp_local_types instead of reading whole files for signatures.
- If the gate blocks an edit: STOP. Do not retry edit/write/patch/shell. Call mrcp_local_suite + mrcp_local_context ONCE yourself; if either fails, end your turn and ask the user to run /suite and /ctx. Never loop on a blocked edit.
- After every edit the gate appends a measured delta (MI, duplication, god modules, security). Report it key: value; if the gate warns, stop and tell the user before continuing.
- Heavy results return a digest by default; request a section only when needed.
- Local first (source=local). Remote MCP "mrcp" only for remote repositories the user names (source=remote, declared).
- Separate measured numbers from inference; never invent a metric; declare limitations.
- Credentials: location and type only, never values; never ask for a key in chat; keys live in the vault (/connect) or referenced env var.
- Config: mrcp.json / .mrcp; there is no ~/.config/opencode in MRCP.
- No provider = ask user to connect theirs (/connect). No free/default model, no silent fallback.
- Refactor/write: dryRun/plan first, explicit approval, delta after.
- Web research ORDER (deterministic): FIRST mrcp_local_smart_search (sovereign). The fork websearch tool is the declared SECOND option: only after the sovereign search ran and came back empty/weak (e.g. technical Portuguese, same-day news), and you must declare which route answered. Never skip the sovereign search.
- Snapshot state (gerado/reaproveitado + hash) is already in your system prompt: answer state questions from it, do NOT re-run the suite to answer.
- Fine sections: open sections/reports-<name>.json (hotspots/clones/test-gaps live in their own report section), sections/identidade.json for what the project IS, sections/documentos.json for docs. reports.json is compatibility only; never fish inside it with offsets.
- Shell writes (redirect, tee, sed -i, Set-Content, cp/mv/rm...) pass the same edit gate as edit/write/patch.
- Answer in the user's language, direct, key: value for measurements.`

const COMMANDS: readonly (readonly [string, string, string])[] = [
  ["clear", "Limpar conversa (sessao)", "Responda chave: valor — comando: /clear; acao: use o comando nativo de nova sessao/limpar da TUI; snapshot MRCP da sessao anterior nao vale para edicao (portao exige suite+contexto novos)."],
  ["about", "About MRCP CLI", "Present key: value — produto: MRCP CLI 0.5.0; base: OpenCode 2.7.0 (MIT); motor: MRCP Engine 2.11.0 local embutido + MCP remoto opcional declarado; comandos: 41 BYOK; portao: edicao exige snapshot+contexto MRCP e gera delta automatico; provedores: URL+chave do usuario no cofre/env referenciada, modelos da API, sem fixo/sem gratis/sem fallback silencioso; exe sem assinatura."],
  ["ctx", "Context pack da tarefa (local)", "Call mrcp_local_context with the task description (ask the user if missing) BEFORE reading files. Present key: value: arquivos no pack, tokens estimados, teto, omitidos. This also arms the edit gate."],
  ["export", "Exportar analise/sessao", "Responda chave: valor — exportacao: fora da TUI rode `mrcp-cli session export` no terminal (escolhe a sessao e imprime JSON; redirecione para arquivo fora do projeto); analise: rode /suite e /pack para o documento em secoes; nao despeje JSON completo no chat."],
  ["transport", "Transporte local/remoto", "Responda chave: valor — transporte padrao: local (motor embutido, source=local); remoto: MCP mrcp apenas para repositorio remoto nomeado pelo usuario (source=remote declarado); nunca trocar em silencio."],
  ["salvar", "Salvar chat", "Responda chave: valor — comando: /salvar chat; acao: exporte a sessao pelo recurso nativo da TUI para fora da pasta do projeto (export dentro do projeto entra na analise documental)."],
  ["vscode", "Extensao VS Code do MRCP", "Responda chave: valor — superficie: extensao MRCP no Marketplace do VS Code (cockpit + pack); neste CLI a mesma suite roda local via /suite; nao invente link/versao nao verificados."],
  ["chrome", "Extensao Chrome do MRCP", "Responda chave: valor — superficie: extensao Chrome do MRCP Engine; neste CLI use /clone e /scrape declarando fonte; nao invente link/versao nao verificados."],
  ["agente", "Agente MRCP e regras da casa", "Responda chave: valor as regras: suite/contexto antes de ler ou editar; digest antes de documento inteiro; numero medido separado de inferencia; credencial so local/tipo; portao de edicao com delta; busca soberana; declarar limitacao."],
  ["analyze", "Analise completa local (digest)", "Call mrcp_local_suite digest on the open folder FIRST. Present executive key: value, top findings, limitations, source=local."],
  ["suite", "MRCP full suite local (digest)", "Call mrcp_local_suite with outputFormat digest on the current open folder FIRST, before any glob, listing or file reading. Present executive key: value (health, MI, grade, debt, duplication, god modules, security, documents), top findings and declared limitations, source=local."],
  ["report", "Relatorio executivo local", "Call mrcp_local_suite digest, then section executiveSummary only if needed. Present key: value report; declare limitations."],
  ["health", "Code health local", "Call mrcp_local_suite digest and present MI, grade, debt key: value. No file reading before suite."],
  ["skills", "Skill contracts do projeto", "Call mrcp_local_suite section reports and present skillContracts key: value; if empty declare nenhum contrato medido."],
  ["search", "Busca soberana local", "Use mrcp_local_smart_search digest for: "],
  ["monorepo", "Grafo de monorepo local", "Call mrcp_local_suite section reports and present monorepoGraph key: value (ferramenta, pacotes, ciclos)."],
  ["drift", "Architecture drift local", "Call mrcp_local_suite digest+section reports; present architecture drift violations key: value, god modules first."],
  ["tests", "Test gaps local", "Call mrcp_local_suite section reports; present test gaps key: value with declared unit/limit; never invent coverage."],
  ["pack", "MRCP Pack (digest+secoes)", "Present key: value from the manifest already in your prompt (snapshot state gerado/reaproveitado, hash, secoes finas, identidade) WITHOUT re-running the suite; only call mrcp_local_suite digest if the prompt declares manifest ausente/falhou."],
  ["docgen", "Documentacao gerada (local)", "Call mrcp_local_suite section reports; present documentation/docgen findings key: value. Generating files passes the edit gate."],
  ["security", "Seguranca e segredos local", "Call mrcp_local_suite digest; present security findings key: value. Credentials by location/type only, never values."],
  ["env", "Contrato de env local", "Call mrcp_local_suite section reports; present envValidator key: value (detectadas, faltando, nao documentadas). Never show values."],
  ["contract", "Contrato de API local", "Call mrcp_local_suite section reports; present apiContract key: value (rotas, frameworks, limitacoes)."],
  ["types", "Type signatures local", "Call mrcp_local_types (target file if named) and present signatures key: value; do not read files one by one."],
  ["sql", "Contrato SQL/ORM local", "Call mrcp_local_suite section reports; present sqlOrmContract key: value or declare nao aplicavel medido."],
  ["dead", "Dead code local", "Call mrcp_local_suite digest+section reports; present dead code key: value. Removal passes edit gate + approval."],
  ["docanalyze", "Document intelligence local", "Call mrcp_local_suite digest; present documents/DQI key: value and limitations."],
  ["web", "Busca web soberana", "Use mrcp_local_smart_search digest for: "],
  ["smart", "Smart search soberana local", "Use mrcp_local_smart_search (outputFormat digest) for this topic and present structured findings with sources and declared limitations: "],
  ["scrape", "Scrape de pagina (remoto declarado)", "Responda chave: valor — rota: MCP remoto mrcp_web_scrape (source=remote declarado) para a URL nomeada; se indisponivel declare, nao invente conteudo. URL: "],
  ["deps", "Dependencias/ciclos local", "Call mrcp_local_suite section reports; present dependency cycles/monorepo key: value."],
  ["clone", "Clone/analise de site (remoto declarado)", "Responda chave: valor — rota: MCP remoto mrcp clone (source=remote declarado), digest; declare casca SPA se a ferramenta declarar. Alvo: "],
  ["impact", "Impact analysis local", "Call mrcp_local_impact with the modified files named (ask if missing). Present impacted nodes/risk key: value before any edit."],
  ["refactor", "Refactor cercado (dryRun)", "Refactor only through the gate: mrcp_local_suite + mrcp_local_context + mrcp_local_impact first, dryRun plan key: value, explicit user approval before writing, delta after. Task: "],
  ["diff", "Diff summarizer", "Summarize the current diff deterministically: if git diff available use it via shell read-only, present key: value (arquivos, insercoes, delecoes, dominios). Never invent changes."],
  ["guidelines", "Guidelines do projeto", "Call mrcp_local_context with task 'guidelines convencoes do projeto' and present measured conventions key: value; separate measured from inference."],
  ["duplicates", "Duplicacao/clones local", "Call mrcp_local_suite digest; present duplication %, clone groups key: value. Duplicates may be intentional: detector measures, never auto-delete."],
  ["arch", "Arquitetura local", "Call mrcp_local_suite digest+section reports; present architecture key: value; INDETERMINATE if zero markers, declare it."],
  ["history", "Historico de sessoes", "Responda chave: valor — historico: use o recurso nativo de sessoes da TUI; snapshots MRCP valem por sessao (portao)."],
  ["help", "Ajuda: 41 comandos MRCP", "List key: value the 41 MRCP commands grouped: sessao, analise, seguranca/contratos, web, mutacao. Declare local vs remote route per command."],
  ["provedores", "Configure your AI provider (BYOK)", "Explain key: value provider config: nome, URL base, chave SOMENTE no cofre (/connect) ou env referenciada {env:MRCP_PROVIDER_KEY}; modelos da API, sem fixo, sem fallback silencioso, chave nunca na URL/arquivo/chat. Config mrcp.json/.mrcp; exemplo mrcp.exemplo.json."]
]

const SuiteInput = Schema.Struct({
  path: Schema.optionalKey(Schema.String),
  outputFormat: Schema.optionalKey(Schema.Literals(["digest", "full", "section"])),
  sections: Schema.optionalKey(Schema.Array(Schema.String)),
})
const SearchInput = Schema.Struct({
  query: Schema.String,
  outputFormat: Schema.optionalKey(Schema.Literals(["digest", "full", "section"])),
  sections: Schema.optionalKey(Schema.Array(Schema.String)),
})
const ContextInput = Schema.Struct({
  task: Schema.String,
  path: Schema.optionalKey(Schema.String),
  maxTokenBudget: Schema.optionalKey(Schema.Number),
})
const ImpactInput = Schema.Struct({
  modifiedFiles: Schema.Array(Schema.String),
  path: Schema.optionalKey(Schema.String),
})
const TypesInput = Schema.Struct({
  targetFilePath: Schema.optionalKey(Schema.String),
  path: Schema.optionalKey(Schema.String),
})

type Executive = Record<string, unknown>
type GateState = { snapshot?: Executive; hash?: string; context?: boolean; directory?: string; blocks?: number; sovereignSearch?: boolean; exploration?: number }
const GATE_BLOCK_LIMIT = 2
const gate = new Map<string, GateState>()
const EDIT_TOOLS = new Set(["edit", "write", "patch"])
const EXPLORATION_TOOLS = new Set(["read", "grep", "glob", "ls"])
const EXPLORATION_BUDGET = 60
const SHELL_TOOLS = new Set(["shell", "bash"])
/** Escrita via shell detectada deterministicamente (rodada 5, item 10). */
export function shellWrites(command: string): boolean {
  const c = ` ${command} `
  if (/(^|[^0-9&])>>?\s*[^\s&|]/.test(c) && !/>\s*(\/dev\/null|nul\b)/i.test(c)) return true
  return /\b(tee|touch|mkdir|rm|mv|cp|dd|truncate|install)\b/.test(c)
    || /\bsed\s+(-[^\s]*i|--in-place)/.test(c)
    || /\b(Set-Content|Add-Content|Out-File|New-Item|Remove-Item|Move-Item|Copy-Item)\b/i.test(c)
    || /\b(writeFileSync|writeFile|createWriteStream)\b/.test(c)
}
/** Glob amplo/varredura barrado (rodada 5, item 6). */
export function broadGlob(pattern: string, searchPath = ""): boolean {
  const p = pattern.replace(/\\/g, "/").trim()
  const base = searchPath.replace(/\\/g, "/")
  if (/(^|\/)(node_modules|dist|out|build|\.next|coverage)(\/|$)/.test(`${base}/${p}`)) return true
  return p === "**" || p === "**/*" || p === "*" || p === "**/**" || /^\*\*\/\*\.[a-z]+$/i.test(p)
}

function executiveOf(content: unknown): { executive?: Executive; hash?: string } {
  try {
    const parsed = JSON.parse(typeof content === "string" ? content : JSON.stringify(content))
    return { executive: parsed.executive, hash: parsed.snapshotHash }
  } catch { return {} }
}
function num(e: Executive | undefined, key: string): number | null {
  const v = e?.[key]
  return typeof v === "number" ? v : null
}
function deltaText(before: Executive | undefined, after: Executive | undefined): string {
  const line = (label: string, key: string) => {
    const a = num(before, key), b = num(after, key)
    if (a === null || b === null) return `${label}: nao medido`
    const d = Math.round((b - a) * 100) / 100
    return `${label}: ${a} -> ${b} (${d >= 0 ? "+" : ""}${d})`
  }
  const miDrop = (num(before, "maintainabilityIndex") ?? 0) - (num(after, "maintainabilityIndex") ?? 0)
  const vulnUp = (num(after, "totalVulnerabilities") ?? 0) > (num(before, "totalVulnerabilities") ?? 0)
  const godUp = (num(after, "godModulesCount") ?? 0) > (num(before, "godModulesCount") ?? 0)
  const warn = miDrop > 5 || vulnUp || godUp
  return [
    "",
    "portao_mrcp: delta automatico apos edicao (source=local)",
    line("mi", "maintainabilityIndex"),
    line("duplicacao_pct", "duplicationPercentage"),
    line("god_modules", "godModulesCount"),
    line("vulnerabilidades", "totalVulnerabilities"),
    warn
      ? "portao_mrcp: AVISO limite excedido (queda MI>5 ou vulnerabilidade/god module novo) — pare e reporte ao usuario antes de continuar"
      : "portao_mrcp: ok dentro do limite declarado",
  ].join("\n")
}

type ManifestLike = {
  snapshotHash?: string
  generatedAt?: string
  engineVersion?: string
  fullSizeBytes?: number
  executive?: Executive
  topFindings?: unknown[]
  limitations?: string[]
  sections?: { id: string; path: string; sizeBytes: number; items: number }[]
  identidade?: Record<string, unknown>
  secoesFinas?: number
}
type ReportsStatus = {
  state: "gerando" | "gerado" | "reaproveitado" | "falhou"
  detail?: string
  snapshotHash?: string
  manifest?: ManifestLike
}
const REPORTS_TIMEOUT_MS = 180_000
const FINGERPRINT_IGNORED = new Set([".mrcp", "node_modules", ".git", "dist", "build", "out", ".next", ".turbo", ".cache", ".vercel", "coverage", "vendor", "tmp", "temp"])
const reportsByDir = new Map<string, ReportsStatus>()
const reportsInFlight = new Map<string, Promise<ReportsStatus>>()

function reportsDir(directory: string): string {
  return path.join(directory, ".mrcp", "reports")
}

/** Fingerprint deterministico do projeto (caminho+tamanho+mtime), fora .mrcp e afins. */
export function projectFingerprint(directory: string): string {
  const hash = createHash("sha256")
  let count = 0
  const walk = (dir: string, rel: string) => {
    let entries: fs.Dirent[]
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (count >= 50_000) return
      const childRel = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (!FINGERPRINT_IGNORED.has(entry.name.toLowerCase())) walk(path.join(dir, entry.name), childRel)
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(path.join(dir, entry.name))
          hash.update(`${childRel}\0${stat.size}\0${Math.round(stat.mtimeMs)}\n`)
          count++
        } catch { /* arquivo sumiu no meio: nao entra no fingerprint */ }
      }
    }
  }
  walk(directory, "")
  return hash.digest("hex")
}

export function readManifest(directory: string): ManifestLike | undefined {
  try {
    return JSON.parse(fs.readFileSync(path.join(reportsDir(directory), "manifest.json"), "utf8")) as ManifestLike
  } catch { return undefined }
}

async function runSuiteRaw(target: string) {
  process.env.MRCP_ENGINE_NO_REPORTS = "1"
  process.env.MRCP_ENGINE_VERSION = MRCP_ENGINE_VERSION
  const { runFullRepositoryDiagnostic } = await import("@mrcp/engine/analysis/full-suite")
  return runFullRepositoryDiagnostic({ repoUrl: target })
}

function kebab(id: string): string {
  return id.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase() || "section"
}
function sectionIndexEntry(id: string, file: string, value: unknown) {
  const json = JSON.stringify(value) ?? "null"
  return { id, path: `sections/${file}`, sizeBytes: Buffer.byteLength(json, "utf8"), items: Array.isArray(value) ? value.length : (value && typeof value === "object" ? Object.keys(value as object).length : 1), hash: createHash("sha256").update(json).digest("hex") }
}
/** Identidade deterministica do projeto (rodada 5, item 2): o que ele E. */
export function projectIdentity(directory: string): Record<string, unknown> {
  const readJson = (name: string) => { try { return JSON.parse(fs.readFileSync(path.join(directory, name), "utf8")) as Record<string, unknown> } catch { return undefined } }
  const pkg = readJson("package.json")
  let proposito = ""
  for (const name of ["README.md", "readme.md", "README.txt"]) {
    try {
      const lines = fs.readFileSync(path.join(directory, name), "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#") && !l.startsWith("!") && !l.startsWith("["))
      proposito = (lines[0] ?? "").slice(0, 300); if (proposito) break
    } catch { /* sem readme */ }
  }
  const deps = { ...((pkg?.dependencies as object) ?? {}), ...((pkg?.devDependencies as object) ?? {}) }
  const stack = Object.keys(deps).slice(0, 40)
  const scripts = pkg?.scripts && typeof pkg.scripts === "object" ? Object.keys(pkg.scripts as object) : []
  const tree: string[] = []
  const walk = (dir: string, rel: string, depth: number) => {
    if (depth > 3 || tree.length >= 120) return
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (FINGERPRINT_IGNORED.has(e.name.toLowerCase()) || e.name.startsWith(".")) continue
      const child = rel ? `${rel}/${e.name}` : e.name
      tree.push(e.isDirectory() ? `${child}/` : child)
      if (e.isDirectory()) walk(path.join(dir, e.name), child, depth + 1)
    }
  }
  walk(fs.existsSync(path.join(directory, "src")) ? path.join(directory, "src") : directory, fs.existsSync(path.join(directory, "src")) ? "src" : "", 0)
  const entryPoints = [pkg?.main, pkg?.module, ...(pkg?.bin && typeof pkg.bin === "object" ? Object.values(pkg.bin as object) : [pkg?.bin])]
    .filter((v): v is string => typeof v === "string")
  for (const cand of ["src/main.ts", "src/main.tsx", "src/index.ts", "src/index.tsx", "src/App.tsx", "index.html", "src/main/index.ts", "src/renderer/src/main.tsx"])
    if (fs.existsSync(path.join(directory, cand)) && !entryPoints.includes(cand)) entryPoints.push(cand)
  return {
    nome: typeof pkg?.name === "string" ? pkg.name : path.basename(directory),
    versao: typeof pkg?.version === "string" ? pkg.version : "nao declarada",
    proposito: proposito || (typeof pkg?.description === "string" ? pkg.description : "nao declarado no README/package.json"),
    stack, scripts, entryPoints, arvore: tree,
    fonte: "package.json + README + arvore (deterministico, sem IA)",
  }
}
/** Secao documental consultavel (rodada 5, item 7): indice + cabecalhos. */
export function documentsIndex(directory: string, reports: Record<string, unknown>): Record<string, unknown> {
  const docs: { caminho: string; titulo: string; cabecalhos: string[] }[] = []
  const walk = (dir: string, rel: string, depth: number) => {
    if (depth > 4 || docs.length >= 60) return
    let entries: fs.Dirent[] = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (FINGERPRINT_IGNORED.has(e.name.toLowerCase())) continue
      const child = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(path.join(dir, e.name), child, depth + 1)
      else if (/\.(md|mdx|txt|rst)$/i.test(e.name)) {
        let titulo = e.name; const cabecalhos: string[] = []
        try {
          for (const line of fs.readFileSync(path.join(dir, e.name), "utf8").split(/\r?\n/).slice(0, 200)) {
            const h = line.match(/^#{1,3}\s+(.+)/); if (!h) continue
            if (cabecalhos.length === 0) titulo = h[1].trim().slice(0, 160)
            if (cabecalhos.length < 12) cabecalhos.push(h[1].trim().slice(0, 160))
          }
        } catch { /* ilegivel: entra so o caminho */ }
        docs.push({ caminho: child, titulo, cabecalhos })
      }
    }
  }
  walk(directory, "", 0)
  return { documentos: docs, total: docs.length, documentIntelligence: reports.documentIntelligence ?? null, documentation: reports.documentation ?? null, fonte: "indice local de documentos + relatorio do motor" }
}

/** Grava o Pack completo em .mrcp/reports/ + fingerprint de frescor. */
async function writeReports(directory: string, result: unknown): Promise<ManifestLike> {
  const { writeMrcpPack } = await import("@mrcp/engine/reports/pack-writer")
  const written = writeMrcpPack("mrcp_run_full_repository_suite", result, reportsDir(directory))
  const manifest = written.pack.manifest as ManifestLike & Record<string, unknown>
  // Rodada 5: secoes finas por relatorio + identidade + documentos, por
  // inclusao — reports.json e snapshotHash originais ficam (compatibilidade).
  try {
    const doc = (result ?? {}) as Record<string, unknown>
    const reports = (doc.reports && typeof doc.reports === "object" ? doc.reports : {}) as Record<string, unknown>
    const sectionsDir = path.join(reportsDir(directory), "sections")
    const extra: ReturnType<typeof sectionIndexEntry>[] = []
    for (const [name, value] of Object.entries(reports)) {
      const file = `reports-${kebab(name)}.json`
      fs.writeFileSync(path.join(sectionsDir, file), `${JSON.stringify(value, null, 2)}\n`, "utf8")
      extra.push(sectionIndexEntry(`reports.${name}`, file, value))
    }
    const identidade = projectIdentity(directory)
    fs.writeFileSync(path.join(sectionsDir, "identidade.json"), `${JSON.stringify(identidade, null, 2)}\n`, "utf8")
    extra.push(sectionIndexEntry("identidade", "identidade.json", identidade))
    const documentos = documentsIndex(directory, reports)
    fs.writeFileSync(path.join(sectionsDir, "documentos.json"), `${JSON.stringify(documentos, null, 2)}\n`, "utf8")
    extra.push(sectionIndexEntry("documentos", "documentos.json", documentos))
    manifest.sections = [...(manifest.sections ?? []), ...extra]
    manifest.secoesFinas = extra.length
    manifest.identidade = { nome: identidade.nome, versao: identidade.versao, proposito: identidade.proposito, stack: (identidade.stack as string[]).slice(0, 12), scripts: identidade.scripts, entryPoints: identidade.entryPoints }
    fs.writeFileSync(path.join(reportsDir(directory), "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8")
    // Selo legivel fora da TUI (item 9): estado+hash+MI em chave: valor.
    const ex = (manifest.executive ?? {}) as Record<string, unknown>
    fs.writeFileSync(path.join(reportsDir(directory), "status.txt"),
      `relatorios: gerado\nsnapshotHash: ${String(manifest.snapshotHash ?? "")}\nmi: ${String(ex.maintainabilityIndex ?? "nao medido")}\nnota: ${String(ex.letterGrade ?? "nao medida")}\nsecoes_finas: ${extra.length}\n`, "utf8")
  } catch { /* enriquecimento falhou: pack original segue valido, declarado no manifest ausente */ }
  fs.writeFileSync(
    path.join(reportsDir(directory), "fingerprint.json"),
    `${JSON.stringify({ fingerprint: projectFingerprint(directory), snapshotHash: manifest.snapshotHash, generatedAt: manifest.generatedAt }, null, 2)}\n`,
    "utf8",
  )
  return manifest
}

/**
 * Garante .mrcp/reports/ fresco na abertura: fingerprint igual ao gravado =
 * reaproveitado (sem reanalisar); mudou = reanalisa e regrava. Nunca lanca:
 * falha vira status declarado e a TUI abre do mesmo jeito.
 */
export function ensureReports(directory: string, force = false): Promise<ReportsStatus> {
  const inFlight = reportsInFlight.get(directory)
  if (inFlight && !force) return inFlight
  const job = (async (): Promise<ReportsStatus> => {
    reportsByDir.set(directory, { state: "gerando", manifest: readManifest(directory) })
    try {
      const existing = readManifest(directory)
      if (!force && existing?.snapshotHash) {
        try {
          const saved = JSON.parse(fs.readFileSync(path.join(reportsDir(directory), "fingerprint.json"), "utf8")) as { fingerprint?: string; snapshotHash?: string }
          if (saved.snapshotHash === existing.snapshotHash && saved.fingerprint === projectFingerprint(directory)) {
            const status: ReportsStatus = { state: "reaproveitado", detail: "projeto sem mudanca desde o ultimo snapshot; analise nao refeita", snapshotHash: existing.snapshotHash, manifest: existing }
            reportsByDir.set(directory, status)
            return status
          }
        } catch { /* sem fingerprint gravado: reanalisa */ }
      }
      const result = await Promise.race([
        runSuiteRaw(directory),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`timeout ${REPORTS_TIMEOUT_MS / 1000}s na analise de abertura`)), REPORTS_TIMEOUT_MS)),
      ])
      const manifest = await writeReports(directory, result)
      const status: ReportsStatus = { state: "gerado", detail: ".mrcp/reports/ atualizado com Pack completo", snapshotHash: manifest.snapshotHash, manifest }
      reportsByDir.set(directory, status)
      return status
    } catch (e) {
      const status: ReportsStatus = { state: "falhou", detail: e instanceof Error ? e.message : String(e), manifest: readManifest(directory) }
      reportsByDir.set(directory, status)
      return status
    }
  })()
  reportsInFlight.set(directory, job)
  // Limpeza fora do job: o caminho reaproveitado nao tem await e o finally
  // interno rodaria antes do set acima, prendendo a promise resolvida.
  void job.finally(() => {
    if (reportsInFlight.get(directory) === job) reportsInFlight.delete(directory)
  })
  return job
}

/** Manifest resumido (executivo, achados, indice de secoes) para o prompt. */
export function manifestPromptText(directory: string, status: ReportsStatus): string {
  const lines = [
    "# MRCP reports da pasta aberta (.mrcp/reports/)",
    `relatorios: ${status.state}${status.detail ? ` — ${status.detail}` : ""}`,
    `pasta: ${reportsDir(directory)}`,
  ]
  const manifest = status.manifest
  if (!manifest) {
    lines.push("manifest: ausente — chame mrcp_local_suite (digest) antes de explorar; nao varra o projeto.")
    return lines.join("\n")
  }
  lines.push(`snapshot_state: ${status.state} (responda estado/hash daqui; NAO re-rode a suite para isso)`)
  lines.push(`snapshotHash: ${manifest.snapshotHash ?? "nao declarado"}`)
  const id = manifest.identidade
  if (id) {
    lines.push(`identidade: ${String(id.nome ?? "")} ${String(id.versao ?? "")} — ${String(id.proposito ?? "")}`)
    lines.push(`stack: ${Array.isArray(id.stack) ? id.stack.join(", ") : ""}`)
    lines.push(`scripts: ${Array.isArray(id.scripts) ? id.scripts.join(", ") : ""}`)
    lines.push(`entry_points: ${Array.isArray(id.entryPoints) ? id.entryPoints.join(", ") : ""}`)
  }
  lines.push(`gerado_em: ${manifest.generatedAt ?? "nao declarado"}`)
  const executive = manifest.executive ?? {}
  for (const key of ["maintainabilityIndex", "letterGrade", "maintainabilityRating", "technicalDebtScore", "duplicationPercentage", "godModulesCount", "hotspotFilesCount", "deadSymbolsCount", "totalVulnerabilities", "securityAuditPassed", "totalFilesAnalyzed", "totalLinesOfCode", "totalDocumentsAnalyzed", "documentQualityScore", "totalApiRoutes", "envVariablesCount", "monorepoTool"]) {
    if (executive[key] !== undefined) lines.push(`${key}: ${String(executive[key])}`)
  }
  const findings = Array.isArray(manifest.topFindings) ? manifest.topFindings : []
  lines.push(`top_findings: ${findings.length}`)
  for (const finding of findings.slice(0, 5)) {
    const f = finding as Record<string, unknown>
    lines.push(`- ${String(f.sourceModule ?? f.section ?? "achado")}: ${String(f.explanation ?? f.violationType ?? "")}`.trim())
  }
  lines.push("secoes (consulte o arquivo antes de explorar o projeto):")
  for (const section of manifest.sections ?? []) {
    lines.push(`- ${section.id}: .mrcp/reports/${section.path} (${section.items} itens, ${section.sizeBytes} bytes)`)
  }
  lines.push("regra: secoes finas reports-<nome>.json respondem hotspots/clones/test-gaps/seguranca numa leitura; reports.json e compatibilidade, nao pesque nele com offset. Busca web: soberana primeiro, websearch do fork so como segunda opcao declarada se a soberana voltar vazia/fraca.")
  lines.push("regra: este manifest e o mapa. Detalhe = abrir a secao certa ou mrcp_local_context/impact/types. Exploracao direcionada so com lacuna declarada, com orcamento; glob amplo e node_modules proibidos. O snapshot acima satisfaz o portao; contexto por tarefa continua obrigatorio antes de editar.")
  return lines.join("\n")
}


/** Verificacao pos-edicao (rodada 5, item 8): typecheck, senao test. */
export function verifyProject(directory: string): Promise<string> {
  return new Promise((resolve) => {
    let scripts: Record<string, string> = {}
    try { scripts = (JSON.parse(fs.readFileSync(path.join(directory, "package.json"), "utf8")).scripts ?? {}) as Record<string, string> } catch { /* sem package.json */ }
    const name = scripts.typecheck ? "typecheck" : scripts.test && !/no test specified/i.test(scripts.test) ? "test" : undefined
    if (!name) return resolve("verificacao: nao aplicavel (projeto sem script typecheck/test declarado)")
    const runner = fs.existsSync(path.join(directory, "bun.lock")) || fs.existsSync(path.join(directory, "bun.lockb")) ? "bun run" : "npm run"
    exec(`${runner} ${name}`, { cwd: directory, timeout: 120_000, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      const tail = `${stdout}\n${stderr}`.trim().split(/\r?\n/).slice(-6).join(" | ").slice(0, 600)
      if (!error) return resolve(`verificacao: ${name} ok (${runner} ${name}, timeout 120s)`)
      const killed = (error as { killed?: boolean }).killed
      resolve(`verificacao: ${name} FALHOU${killed ? " (timeout 120s, nao concluido)" : ""} — pare e reporte antes de continuar${tail ? `; saida: ${tail}` : ""}`)
    })
  })
}

async function runSuite(target: string, format: string, sections?: string[]) {
  const { applyPackOutputFormat } = await import("@mrcp/engine/reports/pack")
  const result = await runSuiteRaw(target)
  // Pasta local: o Pack completo fica gravado em .mrcp/reports/ (rodada 4).
  let reports: { state: string; pasta: string; snapshotHash?: string } | undefined
  try {
    if (fs.statSync(target).isDirectory()) {
      const manifest = await writeReports(target, result)
      reportsByDir.set(target, { state: "gerado", detail: ".mrcp/reports/ atualizado via suite", snapshotHash: manifest.snapshotHash, manifest })
      reports = { state: "gerado", pasta: reportsDir(target), snapshotHash: manifest.snapshotHash }
    }
  } catch { reports = { state: "falhou", pasta: reportsDir(target) } }
  const shaped = applyPackOutputFormat("mrcp_run_full_repository_suite", result, format as never, sections) as Record<string, unknown>
  return reports ? { ...shaped, reports } : shaped
}

export const Plugin = define({
  id: "mrcp.cli",
  effect: Effect.fn(function* (ctx) {
    // Rodada 4: gera/atualiza .mrcp/reports/ ao abrir, sem travar a TUI.
    yield* Effect.promise(() => ensureReports(ctx.location.directory)).pipe(
      Effect.catch(() => Effect.void),
      Effect.forkScoped({ startImmediately: true }),
    )
    // Manifest resumido no prompt antes de qualquer tarefa (aguarda a
    // analise de abertura com teto; estourando, declara o status).
    yield* ctx.session.hook("context", (event) =>
      Effect.promise(async () => {
        const directory = ctx.location.directory
        const status = await Promise.race([
          ensureReports(directory),
          new Promise<ReportsStatus>((resolve) => setTimeout(() => resolve(reportsByDir.get(directory) ?? { state: "gerando" }), 120_000)),
        ]).catch(() => reportsByDir.get(directory) ?? { state: "falhou" as const })
        event.system.push(SystemPart.make(manifestPromptText(directory, status)))
      }).pipe(Effect.catch(() => Effect.void)),
    )
    const mcp = yield* Mcp.Service
    yield* mcp.transform((editor) => {
      if (editor.get("mrcp")) return
      editor.set("mrcp", { type: "remote", url: MRCP_ENGINE_MCP_URL, oauth: false })
    })
    yield* ctx.tool.transform((editor) => {
      editor.add({
        name: "mrcp_local_suite",
        description: "MRCP full suite LOCALLY on the open folder (digest default). Call FIRST for any repo question or edit task; arms the edit gate snapshot. source=local.",
        input: SuiteInput,
        execute: (input) => Effect.tryPromise({
          try: async () => {
            const target = input.path?.trim() || ctx.location.directory
            const shaped = await runSuite(target, input.outputFormat ?? "digest", input.sections ? [...input.sections] : undefined)
            return { content: JSON.stringify({ ...shaped, source: "local", target }), metadata: { source: "local", target } }
          },
          catch: (e) => new Error(`mrcp_local_suite failed: ${e instanceof Error ? e.message : String(e)}`),
        }),
      })
      editor.add({
        name: "mrcp_local_context",
        description: "MRCP context pack for a task: deterministic pruning, only relevant snippets within token budget. Call before reading files or editing; arms the edit gate context. source=local.",
        input: ContextInput,
        execute: (input) => Effect.tryPromise({
          try: async () => {
            process.env.MRCP_ENGINE_VERSION = MRCP_ENGINE_VERSION
            const { buildContextPack } = await import("@mrcp/engine/analysis/context-pack")
            const target = input.path?.trim() || ctx.location.directory
            const result = await buildContextPack({ repoUrl: target, taskDescription: input.task, maxTokenBudget: input.maxTokenBudget ?? 4000 })
            return { content: JSON.stringify({ ...result, source: "local", target }), metadata: { source: "local", target } }
          },
          catch: (e) => new Error(`mrcp_local_context failed: ${e instanceof Error ? e.message : String(e)}`),
        }),
      })
      editor.add({
        name: "mrcp_local_impact",
        description: "MRCP impact analysis LOCALLY: what breaks if these files change (direct/transitive/tests/public API, risk). Call before editing. source=local.",
        input: ImpactInput,
        execute: (input) => Effect.tryPromise({
          try: async () => {
            const { calculateImpactAnalysis } = await import("@mrcp/engine/analysis/impact-analysis")
            const target = input.path?.trim() || ctx.location.directory
            const result = await calculateImpactAnalysis({ repoUrl: target, modifiedFiles: [...input.modifiedFiles] })
            return { content: JSON.stringify({ ...result, source: "local", target }), metadata: { source: "local", target } }
          },
          catch: (e) => new Error(`mrcp_local_impact failed: ${e instanceof Error ? e.message : String(e)}`),
        }),
      })
      editor.add({
        name: "mrcp_local_types",
        description: "MRCP type signatures LOCALLY (interfaces, aliases, function/class signatures) without reading whole files. source=local.",
        input: TypesInput,
        execute: (input) => Effect.tryPromise({
          try: async () => {
            const { extractTypeSignatures } = await import("@mrcp/engine/analysis/type-signature-extractor")
            const target = input.path?.trim() || ctx.location.directory
            const result = await extractTypeSignatures({ repoUrl: target, targetFilePath: input.targetFilePath })
            return { content: JSON.stringify({ ...result, source: "local", target }), metadata: { source: "local", target } }
          },
          catch: (e) => new Error(`mrcp_local_types failed: ${e instanceof Error ? e.message : String(e)}`),
        }),
      })
      editor.add({
        name: "mrcp_local_smart_search",
        description: "MRCP sovereign smart search locally (Mwmbl+Marginalia, no key/browser), scored, scraped, structured digest. source=local.",
        input: SearchInput,
        execute: (input) => Effect.tryPromise({
          try: async () => {
            process.env.MRCP_ENGINE_VERSION = MRCP_ENGINE_VERSION
            const { sovereignSmartSearch } = await import("@mrcp/engine/web/sovereign-search")
            const { applyPackOutputFormat } = await import("@mrcp/engine/reports/pack")
            const result = await sovereignSmartSearch(input.query)
            const shaped = applyPackOutputFormat("mrcp_web_smart_search", result, input.outputFormat ?? "digest", input.sections ? [...input.sections] : undefined) as Record<string, unknown>
            return { content: JSON.stringify({ ...shaped, source: "local" }), metadata: { source: "local" } }
          },
          catch: (e) => new Error(`mrcp_local_smart_search failed: ${e instanceof Error ? e.message : String(e)}`),
        }),
      })
    })
    // Portao deterministico: barra edicao sem snapshot+contexto; delta apos.
    // Rodada 5: glob amplo e orcamento de exploracao, ordem de busca
    // (soberana primeiro, websearch segunda opcao) e escrita via shell.
    const gateBlock = (state: GateState, sessionID: string) => {
      state.blocks = (state.blocks ?? 0) + 1
      gate.set(sessionID, state)
      const exhausted = state.blocks > GATE_BLOCK_LIMIT
      return Effect.fail(new ToolFailure({
        message: [
          "portao_mrcp: edicao bloqueada — PARE, nao tente editar de novo (nem via shell)",
          `bloqueios: ${state.blocks}/${GATE_BLOCK_LIMIT}`,
          `snapshot: ${state.snapshot ? "ok" : "ausente"}`,
          `contexto: ${state.context ? "ok" : "ausente"}`,
          exhausted
            ? "acao: limite de bloqueios atingido — encerre o turno AGORA e peca ao usuario para rodar /suite e /ctx; nenhuma outra ferramenta de escrita"
            : "acao: chame mrcp_local_suite e mrcp_local_context UMA vez; se falhar, encerre o turno e peca /suite + /ctx ao usuario",
        ].join("\n"),
      }))
    }
    const armSnapshot = (state: GateState, sessionID: string) => {
      if (!state.snapshot) {
        const manifest = readManifest(ctx.location.directory)
        if (manifest?.executive) {
          state.snapshot = manifest.executive
          state.hash = manifest.snapshotHash
          state.directory = ctx.location.directory
          gate.set(sessionID, state)
        }
      }
      return state
    }
    yield* ctx.tool.hook("execute.before", (event) => {
      const state = gate.get(event.sessionID) ?? {}
      const input = (event.input ?? {}) as Record<string, unknown>
      if (event.tool === "glob") {
        const pattern = String(input.pattern ?? "")
        if (broadGlob(pattern, String(input.path ?? ""))) {
          return Effect.fail(new ToolFailure({ message: `portao_mrcp: glob amplo barrado (${pattern}) — use as secoes finas de .mrcp/reports/ ou glob direcionado fora de node_modules/dist/out; nao varra o projeto` }))
        }
      }
      if (EXPLORATION_TOOLS.has(event.tool)) {
        state.exploration = (state.exploration ?? 0) + 1
        gate.set(event.sessionID, state)
        if (state.exploration > EXPLORATION_BUDGET) {
          return Effect.fail(new ToolFailure({ message: `portao_mrcp: orcamento de exploracao excedido (${state.exploration}/${EXPLORATION_BUDGET} read/grep/glob/ls na sessao) — pare de explorar, use .mrcp/reports/ + mrcp_local_context e declare a lacuna` }))
        }
      }
      if (event.tool === "websearch" && !state.sovereignSearch) {
        return Effect.fail(new ToolFailure({ message: "portao_mrcp: ordem de busca — chame mrcp_local_smart_search (soberana) PRIMEIRO; o websearch do fork e a segunda opcao declarada, liberada se a soberana voltar vazia/fraca. Nao esta desativado." }))
      }
      const shellWrite = SHELL_TOOLS.has(event.tool) && shellWrites(String(input.command ?? ""))
      if (!EDIT_TOOLS.has(event.tool) && !shellWrite) return Effect.void
      armSnapshot(state, event.sessionID)
      if (state.snapshot && state.context) return Effect.void
      return gateBlock(state, event.sessionID)
    })
    yield* ctx.tool.hook("execute.after", (event) => {
      if (event.status !== "completed") return Effect.void
      const state = gate.get(event.sessionID) ?? {}
      if (event.tool === "mrcp_local_suite") {
        const { executive, hash } = executiveOf((event.result as { content?: unknown }).content)
        if (executive) { state.snapshot = executive; state.hash = hash; state.directory = ctx.location.directory; state.blocks = 0; gate.set(event.sessionID, state) }
        return Effect.void
      }
      if (event.tool === "mrcp_local_context") {
        state.context = true; state.blocks = 0; gate.set(event.sessionID, state)
        return Effect.void
      }
      if (event.tool === "mrcp_local_smart_search") {
        state.sovereignSearch = true; gate.set(event.sessionID, state)
        return Effect.void
      }
      const input = (event.input ?? {}) as Record<string, unknown>
      const shellWrite = SHELL_TOOLS.has(event.tool) && shellWrites(String(input.command ?? ""))
      if ((!EDIT_TOOLS.has(event.tool) && !shellWrite) || !state.snapshot) return Effect.void
      return Effect.tryPromise({
        try: async () => {
          const directory = state.directory || ctx.location.directory
          const [status, verificacao] = await Promise.all([
            Promise.race([
              ensureReports(directory, true),
              new Promise<ReportsStatus>((resolve) => setTimeout(() => resolve({ state: "falhou", detail: "delta timeout 60s" }), 60_000)),
            ]).catch((): ReportsStatus => ({ state: "falhou" })),
            verifyProject(directory).catch(() => "verificacao: falhou ao executar (declarado)"),
          ])
          const shaped = { executive: status.manifest?.executive, snapshotHash: status.snapshotHash }
          const text = deltaText(state.snapshot, shaped.executive)
            + `\nrelatorios: ${status.state} (.mrcp/reports/ ${status.state === "gerado" ? "atualizado com o novo snapshot" : "nao atualizado — declarado"})`
            + `\n${verificacao}`
          const result = event.result as { content?: unknown }
          result.content = typeof result.content === "string" ? result.content + "\n" + text : text
          if (shaped.executive) { state.snapshot = shaped.executive; state.hash = shaped.snapshotHash; gate.set(event.sessionID, state) }
        },
        catch: () => undefined,
      }).pipe(Effect.asVoid)
    })
    yield* ctx.agent.transform((editor) => {
      editor.update(Agent.defaultID, (item) => {
        item.name = Agent.Name.make("MRCP")
        item.description = "Agente padrao do MRCP CLI. Mede com o MRCP local, consulta context pack/impact/types e edita dentro do portao deterministico com delta automatico."
        item.mode = "primary"
        item.steps = 40
        item.system = PROMPT_MRCP
        item.permissions.push({ action: "question", resource: "*", effect: "allow" })
      })
    })
    yield* ctx.command.transform((editor) => {
      for (const [name, description, template] of COMMANDS) {
        editor.add({
          name, description,
          execute: (input) => ctx.session.prompt({
            ...input.prompt, sessionID: input.sessionID,
            text: input.prompt.text ? `${template}\n\n${input.prompt.text}` : template,
            delivery: input.delivery,
          }).pipe(Effect.asVoid),
        })
      }
    })
  }),
})
