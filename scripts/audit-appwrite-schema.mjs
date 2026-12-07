import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = resolve(projectRoot, ".env");

const APPWRITE_ENDPOINT = "https://nyc.cloud.appwrite.io/v1";
const PROJECT_ID = "6b15f1490026afaa0c2c";
const DATABASE_ID = "6b15f77b001bcdeef805";

function parseEnv(source) {
  const values = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    values[match[1]] = value;
  }
  return values;
}

async function main() {
  const envText = await readFile(envPath, "utf8");
  const env = parseEnv(envText);
  const apiKey =
    env.APPWRITE_SCHEMA_AUDIT_KEY ||
    env.APPWRITE_FUNCTIONS_ADMIN_KEY ||
    env.APPWRITE_SCHEMA_MIGRATION_KEY ||
    env.APPWRITE_API_KEY;

  if (!apiKey) {
    console.error(
      "Chave ausente. Configure APPWRITE_SCHEMA_AUDIT_KEY no .env; não cole a chave no terminal.",
    );
    process.exitCode = 2;
    return;
  }

  const headers = {
    "X-Appwrite-Project": PROJECT_ID,
    "X-Appwrite-Key": apiKey,
    "Content-Type": "application/json",
  };

  async function get(path) {
    const response = await fetch(APPWRITE_ENDPOINT + path, {
      method: "GET",
      headers,
    });

    let body = {};
    try {
      body = await response.json();
    } catch {
      // A resposta sem JSON não deve interromper a auditoria.
    }

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        type: typeof body.type === "string" ? body.type : "api_error",
      };
    }

    return { ok: true, data: body };
  }

  console.log("Consultando metadados do Appwrite (nenhuma linha será lida ou alterada)...");
  const tables = [];
  let cursorAfter = "";
  for (let pageNumber = 0; pageNumber < 20; pageNumber++) {
    const cursor = cursorAfter ? "&cursorAfter=" + encodeURIComponent(cursorAfter) : "";
    const tableResult = await get(
      "/tablesdb/" + DATABASE_ID + "/tables?limit=25" + cursor,
    );
    if (!tableResult.ok) {
      console.error(
        "Falha ao listar tabelas: HTTP " + tableResult.status + " (" + tableResult.type + ").",
      );
      console.error(
        "A chave precisa de tables.read, columns.read e indexes.read.",
      );
      process.exitCode = 2;
      return;
    }
    const page = Array.isArray(tableResult.data.tables) ? tableResult.data.tables : [];
    if (page.length === 0) break;
    tables.push(...page);
    if (page.length < 25) break;
    cursorAfter = page[page.length - 1].$id;
  }

  const report = {
    generatedAt: new Date().toISOString(),
    projectId: PROJECT_ID,
    databaseId: DATABASE_ID,
    tableCount: tables.length,
    tables: [],
    errors: [],
  };

  for (const table of tables) {
    const tableId = table.$id;
    const [columnsResult, indexesResult] = await Promise.all([
      get(
        "/tablesdb/" + DATABASE_ID + "/tables/" + encodeURIComponent(tableId) + "/columns?limit=100",
      ),
      get(
        "/tablesdb/" + DATABASE_ID + "/tables/" + encodeURIComponent(tableId) + "/indexes?limit=100",
      ),
    ]);

    const columns = columnsResult.ok
      ? (columnsResult.data.columns ?? []).map((column) => ({
          key: column.key,
          type: column.type,
          required: column.required,
          array: column.array,
          size: column.size,
          elements: column.elements,
          status: column.status,
          default: column.default,
          min: column.min,
          max: column.max,
        }))
      : [];

    const indexes = indexesResult.ok
      ? (indexesResult.data.indexes ?? []).map((index) => ({
          key: index.key,
          type: index.type,
          columns: index.columns ?? index.attributes,
          status: index.status,
        }))
      : [];

    const permissions = Array.isArray(table.$permissions)
      ? table.$permissions
      : Array.isArray(table.permissions)
        ? table.permissions
        : [];

    report.tables.push({
      id: tableId,
      name: table.name,
      enabled: table.enabled,
      rowSecurity: table.rowSecurity,
      permissions,
      columns,
      indexes,
    });

    if (!columnsResult.ok) {
      report.errors.push({
        tableId,
        section: "columns",
        status: columnsResult.status,
        type: columnsResult.type,
      });
    }

    if (!indexesResult.ok) {
      report.errors.push({
        tableId,
        section: "indexes",
        status: indexesResult.status,
        type: indexesResult.type,
      });
    }

    console.log(
      table.name + " (" + tableId + "): " + columns.length + " colunas, " + indexes.length + " índices",
    );
  }

  const outputPath = resolve(projectRoot, "APPWRITE_SCHEMA_AUDIT.json");
  await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", "utf8");

  console.log("Auditoria salva em " + outputPath);
  console.log(
    "Resumo: " + report.tableCount + " tabelas; " + report.errors.length + " erro(s) de metadados.",
  );
  if (report.errors.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error(
    "Auditoria interrompida: " + (error instanceof Error ? error.message : "erro desconhecido"),
  );
  process.exitCode = 1;
});
