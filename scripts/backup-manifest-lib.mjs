// Biblioteca somente leitura para manifesto e verificação de integridade
// de um diretório de backup local.
//
// Por construção: nenhuma rede, nenhum acesso a banco/Drive/produção,
// nenhuma restauração e nenhuma escrita. Quem escreve o manifesto é
// apenas o CLI backup-manifest.mjs, no arquivo explicitamente informado.
// Não lê variáveis de ambiente nem segredos.
//
// Formato do manifesto (versão 1):
// {
//   "formato": 1,
//   "algoritmo": "sha256",
//   "gerado_em": "<ISO 8601>",
//   "total_arquivos": <n>,
//   "total_bytes": <n>,
//   "arquivos": [{ "path": "relativo/com/barras", "bytes": <n>, "sha256": "<hex>" }]
// }
// Manifestos antigos (sem "formato"/"algoritmo", com "diretorio") também
// são aceitos na verificação; o caminho absoluto antigo é ignorado.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import path from "node:path";

export const FLAGS_PROIBIDAS = ["--apply", "--restore", "--production", "--producao"];

export function recusarFlagsProibidas(args) {
  const proibidas = args.filter((arg) => FLAGS_PROIBIDAS.includes(arg));
  if (proibidas.length) {
    throw new Error(
      "Recusado: " + proibidas.join(", ") +
        ". Estes scripts são somente leitura e não executam backup nem restauração.",
    );
  }
}

// Lê opções no formato "--nome valor". Recusa opção desconhecida ou sem valor
// para que um erro de digitação nunca vire uma operação diferente da pedida.
export function lerOpcoes(args, permitidas) {
  const opcoes = {};
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!permitidas.includes(arg)) throw new Error("Opção desconhecida: " + arg);
    const valor = args[i + 1];
    if (valor === undefined || valor.startsWith("--")) {
      throw new Error("Informe um valor para " + arg + ".");
    }
    opcoes[arg] = valor;
    i += 1;
  }
  return opcoes;
}

async function hashArquivo(full) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(full)) {
    bytes += chunk.length;
    hash.update(chunk);
  }
  return { bytes, sha256: hash.digest("hex") };
}

// Lista arquivos reais (links simbólicos ignorados de propósito) com
// caminhos relativos usando "/" em qualquer sistema operacional, ordenados.
export async function listarArquivos(root, { excluir = [] } = {}) {
  const excluidos = new Set(excluir.map((p) => path.resolve(p)));
  const encontrados = [];
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.isFile() && !excluidos.has(path.resolve(full))) {
        encontrados.push(path.relative(root, full).split(path.sep).join("/"));
      }
    }
  }
  await walk(root);
  return encontrados.sort();
}

export async function exigirDiretorio(dir) {
  const root = path.resolve(dir);
  const info = await stat(root).catch(() => null);
  if (!info?.isDirectory()) throw new Error("Diretório não encontrado: " + root);
  return root;
}

export async function gerarManifesto(dir, { excluir = [], agora = new Date() } = {}) {
  const root = await exigirDiretorio(dir);
  const relativos = await listarArquivos(root, { excluir });
  const arquivos = [];
  for (const relativo of relativos) {
    const { bytes, sha256 } = await hashArquivo(path.join(root, relativo));
    arquivos.push({ path: relativo, bytes, sha256 });
  }
  return {
    formato: 1,
    algoritmo: "sha256",
    gerado_em: agora.toISOString(),
    total_arquivos: arquivos.length,
    total_bytes: arquivos.reduce((soma, arquivo) => soma + arquivo.bytes, 0),
    arquivos,
  };
}

// Valida a estrutura do manifesto antes de confiar nele. Em especial recusa
// caminhos absolutos ou com ".." (um manifesto adulterado não pode fazer a
// verificação ler arquivos fora do diretório de backup), duplicados e
// hashes/tamanhos malformados.
export function validarManifesto(manifesto) {
  if (!manifesto || typeof manifesto !== "object" || Array.isArray(manifesto)) {
    throw new Error("Manifesto inválido: esperado um objeto JSON.");
  }
  if (manifesto.formato !== undefined && manifesto.formato !== 1) {
    throw new Error("Manifesto inválido: formato não suportado: " + manifesto.formato);
  }
  if (manifesto.algoritmo !== undefined && manifesto.algoritmo !== "sha256") {
    throw new Error("Manifesto inválido: algoritmo não suportado: " + manifesto.algoritmo);
  }
  if (!Array.isArray(manifesto.arquivos)) {
    throw new Error("Manifesto inválido: campo 'arquivos' deve ser uma lista.");
  }
  const vistos = new Set();
  for (const arquivo of manifesto.arquivos) {
    const caminho = arquivo?.path;
    if (typeof caminho !== "string" || !caminho) {
      throw new Error("Manifesto inválido: arquivo sem caminho.");
    }
    const segmentos = caminho.split("/");
    if (
      path.isAbsolute(caminho) ||
      caminho.includes("\\") ||
      segmentos.some((s) => s === "" || s === "." || s === "..")
    ) {
      throw new Error("Manifesto inválido: caminho não permitido: " + caminho);
    }
    if (vistos.has(caminho)) {
      throw new Error("Manifesto inválido: caminho duplicado: " + caminho);
    }
    vistos.add(caminho);
    if (!Number.isSafeInteger(arquivo.bytes) || arquivo.bytes < 0) {
      throw new Error("Manifesto inválido: tamanho inválido para " + caminho);
    }
    if (typeof arquivo.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(arquivo.sha256)) {
      throw new Error("Manifesto inválido: sha256 inválido para " + caminho);
    }
  }
  if (
    manifesto.total_arquivos !== undefined &&
    manifesto.total_arquivos !== manifesto.arquivos.length
  ) {
    throw new Error("Manifesto inválido: total_arquivos não confere com a lista.");
  }
  const totalBytes = manifesto.arquivos.reduce((soma, a) => soma + a.bytes, 0);
  if (manifesto.total_bytes !== undefined && manifesto.total_bytes !== totalBytes) {
    throw new Error("Manifesto inválido: total_bytes não confere com a lista.");
  }
  return manifesto;
}

// Confere um diretório contra o manifesto, sem escrever nada.
// Retorna { ok, verificados, faltando, alterados, extras } com listas
// ordenadas de caminhos relativos. "extras" são arquivos presentes no
// diretório e ausentes do manifesto (ex.: cópia incompleta ou arquivo a
// mais); o arquivo do próprio manifesto pode ser excluído via `excluir`.
export async function verificarManifesto(dir, manifesto, { excluir = [] } = {}) {
  validarManifesto(manifesto);
  const root = await exigirDiretorio(dir);
  const esperados = new Map(manifesto.arquivos.map((a) => [a.path, a]));
  const presentes = await listarArquivos(root, { excluir });
  const presentesSet = new Set(presentes);

  const faltando = [];
  const alterados = [];
  let verificados = 0;
  for (const [caminho, esperado] of esperados) {
    if (!presentesSet.has(caminho)) {
      faltando.push(caminho);
      continue;
    }
    const atual = await hashArquivo(path.join(root, caminho));
    if (atual.bytes !== esperado.bytes || atual.sha256 !== esperado.sha256) {
      alterados.push(caminho);
    } else {
      verificados += 1;
    }
  }
  const extras = presentes.filter((caminho) => !esperados.has(caminho));
  faltando.sort();
  alterados.sort();
  extras.sort();
  return {
    ok: faltando.length === 0 && alterados.length === 0 && extras.length === 0,
    verificados,
    faltando,
    alterados,
    extras,
  };
}
