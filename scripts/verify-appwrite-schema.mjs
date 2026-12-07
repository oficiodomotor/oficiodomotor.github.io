import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve("C:\\Users\\iaras\\oficina-moto");
const expected = JSON.parse(await readFile(resolve(root, "APPWRITE_TYPED_SCHEMA.json"), "utf8"));
const actual = JSON.parse(await readFile(resolve(root, "APPWRITE_SCHEMA_AUDIT.json"), "utf8"));
const errors = [];
let actualColumnCount = 0;
let actualIndexCount = 0;

for (const targetTable of expected.tables) {
  const table = actual.tables.find((item) => item.id === targetTable.id);
  if (!table) {
    errors.push("Tabela ausente: " + targetTable.name);
    continue;
  }
  if (!table.enabled) errors.push(targetTable.name + ": tabela desabilitada.");
  if (table.rowSecurity !== true) errors.push(targetTable.name + ": Row Security não está habilitado.");
  if ((table.permissions || []).length !== 0) {
    errors.push(targetTable.name + ": permissões gerais inesperadas.");
  }

  const columnMap = new Map((table.columns || []).map((item) => [item.key, item]));
  actualColumnCount += columnMap.size;
  if (columnMap.size !== targetTable.columns.length) {
    errors.push(
      targetTable.name + ": esperado " + targetTable.columns.length +
      " colunas, encontrado " + columnMap.size + ".",
    );
  }

  for (const target of targetTable.columns) {
    const column = columnMap.get(target.key);
    if (!column) {
      errors.push(targetTable.name + "." + target.key + ": coluna ausente.");
      continue;
    }
    const normalizedType =
      target.type === "enum" && column.type === "string" &&
      Array.isArray(column.elements)
        ? "enum"
        : column.type;
    if (normalizedType !== target.type) {
      errors.push(targetTable.name + "." + target.key + ": tipo " + normalizedType + ", esperado " + target.type + ".");
    }
    if (Boolean(column.required) !== Boolean(target.required)) {
      errors.push(targetTable.name + "." + target.key + ": required divergente.");
    }
    if (target.size !== undefined && column.size !== target.size) {
      errors.push(targetTable.name + "." + target.key + ": tamanho divergente.");
    }
    if (target.elements !== undefined &&
        JSON.stringify(column.elements || []) !== JSON.stringify(target.elements)) {
      errors.push(targetTable.name + "." + target.key + ": enum divergente.");
    }
    if (target.default !== undefined && column.default !== target.default) {
      errors.push(targetTable.name + "." + target.key + ": default divergente.");
    }
    if (target.min !== undefined && column.min !== target.min) {
      errors.push(targetTable.name + "." + target.key + ": limite mínimo divergente.");
    }
    if (target.max !== undefined && column.max !== target.max) {
      errors.push(targetTable.name + "." + target.key + ": limite máximo divergente.");
    }
    if (column.status !== "available") {
      errors.push(targetTable.name + "." + target.key + ": coluna não disponível.");
    }
  }

  const indexMap = new Map((table.indexes || []).map((item) => [item.key, item]));
  actualIndexCount += indexMap.size;
  if (indexMap.size !== targetTable.indexes.length) {
    errors.push(
      targetTable.name + ": esperado " + targetTable.indexes.length +
      " índices, encontrado " + indexMap.size + ".",
    );
  }

  for (const target of targetTable.indexes) {
    const index = indexMap.get(target.key);
    if (!index) {
      errors.push(targetTable.name + "." + target.key + ": índice ausente.");
      continue;
    }
    if (index.type !== target.type) {
      errors.push(targetTable.name + "." + target.key + ": tipo de índice divergente.");
    }
    const actualColumns = index.columns || [];
    if (JSON.stringify(actualColumns) !== JSON.stringify(target.columns)) {
      errors.push(targetTable.name + "." + target.key + ": colunas do índice divergentes.");
    }
    if (index.status !== "available") {
      errors.push(targetTable.name + "." + target.key + ": índice não disponível.");
    }
  }
}

console.log("TABELAS_VERIFICADAS " + expected.tables.length);
console.log("COLUNAS_VERIFICADAS " + actualColumnCount);
console.log("INDICES_VERIFICADOS " + actualIndexCount);
console.log("ROW_SECURITY_OK " + (errors.every((item) => !item.includes("Row Security"))));
console.log("SEM_PERMISSOES_GERAIS " + (errors.every((item) => !item.includes("permissões gerais"))));

if (errors.length) {
  console.error("VERIFICACAO_FALHOU " + errors.length);
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log("SCHEMA_VERIFIED true");
}
