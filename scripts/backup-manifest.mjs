#!/usr/bin/env node
// Gera um manifesto de checksums (SHA-256) de um diretório de backup local.
//
// Modo seguro por construção:
// - somente leitura do diretório informado; nenhuma rede, nenhum acesso a
//   banco/Drive/produção, nenhuma restauração;
// - recusa flags de aplicação/produção: este script nunca escreve fora do
//   arquivo de manifesto explicitamente informado com --out;
// - não lê variáveis de ambiente nem segredos;
// - o manifesto não guarda o caminho absoluto do diretório.
//
// Uso:
//   node scripts/backup-manifest.mjs --dir <diretorio-do-backup>
//   node scripts/backup-manifest.mjs --dir <diretorio> --out manifesto.json
//
// Para conferir depois: node scripts/backup-verify.mjs --dir <diretorio>
// --manifest manifesto.json
// Procedimento genérico: docs/backup-restauracao.md
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { gerarManifesto, lerOpcoes, recusarFlagsProibidas } from "./backup-manifest-lib.mjs";

const args = process.argv.slice(2);
try {
  recusarFlagsProibidas(args);
  const opcoes = lerOpcoes(args, ["--dir", "--out"]);
  if (!opcoes["--dir"]) throw new Error("Informe --dir <diretorio-do-backup>.");

  const out = opcoes["--out"] ? path.resolve(opcoes["--out"]) : null;
  // Se o manifesto ficar dentro do diretório, ele não entra na própria lista.
  const manifesto = await gerarManifesto(opcoes["--dir"], { excluir: out ? [out] : [] });
  const serialized = JSON.stringify(manifesto, null, 2) + "\n";
  if (out) {
    await writeFile(out, serialized, "utf8");
    console.error("Manifesto gravado em " + out + " (" + manifesto.total_arquivos + " arquivos).");
  } else {
    process.stdout.write(serialized);
  }
} catch (erro) {
  console.error(erro.message);
  process.exit(2);
}
