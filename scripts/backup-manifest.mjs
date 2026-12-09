#!/usr/bin/env node
// Gera um manifesto de checksums (SHA-256) de um diretório de backup local.
//
// Modo seguro por construção:
// - somente leitura do diretório informado; nenhuma rede, nenhum Appwrite,
//   nenhum Google Drive, nenhuma restauração;
// - recusa flags de aplicação/produção: este script nunca escreve fora do
//   arquivo de manifesto explicitamente informado com --out;
// - não lê variáveis de ambiente nem segredos.
//
// Uso:
//   node scripts/backup-manifest.mjs --dir <diretorio-do-backup>
//   node scripts/backup-manifest.mjs --dir <diretorio> --out manifesto.json
//
// O manifesto serve para conferir integridade antes/depois de copiar um
// backup e durante o ensaio de restauração em ambiente isolado
// (ver BACKUP_RESTORE_RUNBOOK.md).
import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const args = process.argv.slice(2);
const forbidden = args.filter((arg) =>
  ["--apply", "--restore", "--production", "--producao"].includes(arg),
);
if (forbidden.length) {
  console.error(
    "Recusado: " + forbidden.join(", ") +
      ". Este script é somente leitura (dry-run) e não executa backup nem restauração.",
  );
  process.exit(2);
}

function option(name) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
}

const dir = option("--dir");
const out = option("--out");
if (!dir) {
  console.error("Informe --dir <diretorio-do-backup>.");
  process.exit(2);
}

async function walk(current, base) {
  const entries = await readdir(current, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(current, entry.name);
    if (entry.isDirectory()) files.push(...await walk(full, base));
    else if (entry.isFile()) files.push(path.relative(base, full));
    // Links simbólicos são ignorados de propósito: manifesto só de arquivos reais.
  }
  return files;
}

const root = path.resolve(dir);
const rootStat = await stat(root).catch(() => null);
if (!rootStat?.isDirectory()) {
  console.error("Diretório não encontrado: " + root);
  process.exit(2);
}

const relativeFiles = await walk(root, root);
const files = [];
for (const relative of relativeFiles) {
  const content = await readFile(path.join(root, relative));
  files.push({
    path: relative.split(path.sep).join("/"),
    bytes: content.length,
    sha256: createHash("sha256").update(content).digest("hex"),
  });
}

const manifest = {
  gerado_em: new Date().toISOString(),
  diretorio: root,
  total_arquivos: files.length,
  total_bytes: files.reduce((sum, file) => sum + file.bytes, 0),
  arquivos: files,
};
const serialized = JSON.stringify(manifest, null, 2) + "\n";
if (out) {
  await writeFile(path.resolve(out), serialized, "utf8");
  console.error("Manifesto gravado em " + path.resolve(out) + " (" + files.length + " arquivos).");
} else {
  process.stdout.write(serialized);
}
