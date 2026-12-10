#!/usr/bin/env node
// Confere a integridade de um diretório de backup local contra um manifesto
// gerado por scripts/backup-manifest.mjs.
//
// Somente leitura: nenhuma rede, nenhum acesso a banco/Drive/produção,
// nenhuma restauração e nenhuma escrita. Não lê variáveis de ambiente
// nem segredos.
//
// Uso:
//   node scripts/backup-verify.mjs --dir <diretorio> --manifest manifesto.json
//   node scripts/backup-verify.mjs --dir <diretorio> --manifest manifesto.json --json
//
// Códigos de saída: 0 = íntegro; 1 = divergências encontradas;
// 2 = erro de uso, manifesto inválido ou diretório/arquivo não encontrado.
//
// Integridade conferida não prova que a restauração funciona: o ensaio de
// restauração em ambiente isolado continua necessário
// (ver docs/backup-restauracao.md).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { recusarFlagsProibidas, verificarManifesto } from "./backup-manifest-lib.mjs";

const args = process.argv.slice(2);
try {
  recusarFlagsProibidas(args);
  const json = args.includes("--json");
  const restantes = args.filter((arg) => arg !== "--json");
  const opcoes = {};
  for (let i = 0; i < restantes.length; i += 1) {
    const arg = restantes[i];
    if (!["--dir", "--manifest"].includes(arg)) throw new Error("Opção desconhecida: " + arg);
    const valor = restantes[i + 1];
    if (valor === undefined || valor.startsWith("--")) {
      throw new Error("Informe um valor para " + arg + ".");
    }
    opcoes[arg] = valor;
    i += 1;
  }
  if (!opcoes["--dir"] || !opcoes["--manifest"]) {
    throw new Error("Informe --dir <diretorio> e --manifest <manifesto.json>.");
  }

  const manifestoPath = path.resolve(opcoes["--manifest"]);
  let manifesto;
  try {
    manifesto = JSON.parse(await readFile(manifestoPath, "utf8"));
  } catch {
    throw new Error("Não foi possível ler o manifesto JSON: " + manifestoPath);
  }
  // O manifesto pode ficar dentro do diretório sem virar "arquivo extra".
  const resultado = await verificarManifesto(opcoes["--dir"], manifesto, {
    excluir: [manifestoPath],
  });

  if (json) {
    process.stdout.write(JSON.stringify(resultado, null, 2) + "\n");
  } else if (resultado.ok) {
    console.log("OK: " + resultado.verificados + " arquivo(s) íntegro(s), nenhuma divergência.");
  } else {
    console.log("DIVERGÊNCIAS: " + resultado.verificados + " arquivo(s) íntegro(s).");
    for (const caminho of resultado.faltando) console.log("  faltando: " + caminho);
    for (const caminho of resultado.alterados) console.log("  alterado: " + caminho);
    for (const caminho of resultado.extras) console.log("  extra:    " + caminho);
  }
  process.exit(resultado.ok ? 0 : 1);
} catch (erro) {
  console.error(erro.message);
  process.exit(2);
}
