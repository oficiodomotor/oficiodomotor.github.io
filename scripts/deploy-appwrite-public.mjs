import { access, readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, Functions } from "../functions/oficiomotor-api/node_modules/node-appwrite/dist/index.mjs";
import { InputFile } from "../functions/oficiomotor-api/node_modules/node-appwrite/dist/inputFile.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = resolve(root, ".env");
const archivePath = resolve(
  process.env.TEMP || "C:\\Users\\iaras\\AppData\\Local\\Temp",
  "oficiomotor-public.tar.gz",
);
const endpoint = "https://nyc.cloud.appwrite.io/v1";
const projectId = "6b15f1490026afaa0c2c";
const functionId = "6b1606ad001a04e06e14";
const execute = ["any"];
const scopes = ["rows.read", "rows.write", "users.read", "users.write"];

function parseEnv(source) {
  const values = {};
  for (const rawLine of source.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(/^([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    values[match[1]] = value;
  }
  return values;
}
const sorted = (values) => [...(values || [])].sort();

async function main() {
  await access(archivePath);
  const fs = await import("node:fs/promises");
  const stats = await fs.stat(archivePath);
  if (stats.size < 300 || stats.size > 10 * 1024 * 1024) {
    throw new Error("Pacote público com tamanho inesperado.");
  }

  if (!process.argv.includes("--deploy")) {
    console.log("PUBLIC_PACKAGE_READY true");
    console.log("PUBLIC_PACKAGE_BYTES " + stats.size);
    console.log("FUNCTION_ID " + functionId);
    console.log("EXECUTE any");
    console.log("SCOPES " + scopes.join(","));
    console.log("Nenhuma alteração enviada. Use --deploy para publicar.");
    return;
  }

  const env = parseEnv(await readFile(envPath, "utf8"));
  const key = env.APPWRITE_BACKEND_ADMIN_KEY;
  if (!key) throw new Error("APPWRITE_BACKEND_ADMIN_KEY ausente no .env.");

  const adminClient = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(key);
  const adminFunctions = new Functions(adminClient);

  let current = null;
  try {
    current = await adminFunctions.get({ functionId });
  } catch (error) {
    if (Number(error?.code) !== 404) throw error;
  }

  if (!current) {
    throw new Error("A Function de diagnóstico que será reaproveitada não foi encontrada. Nenhuma nova Function será criada para respeitar o limite do plano.");
  }

  const oldDiagnosticConfig =
    current.runtime === "node-22" &&
    current.enabled === true &&
    current.entrypoint === "index.js" &&
    JSON.stringify(sorted(current.execute)) === JSON.stringify([]) &&
    JSON.stringify(sorted(current.scopes)) === JSON.stringify(["rows.read"]);
  const previousPublicConfig =
    current.runtime === "node-22" &&
    current.enabled === true &&
    current.entrypoint === "index.js" &&
    JSON.stringify(sorted(current.execute)) === JSON.stringify(execute) &&
    JSON.stringify(sorted(current.scopes)) === JSON.stringify(["rows.read", "rows.write"]);
  const finalPublicConfig =
    current.runtime === "node-22" &&
    current.enabled === true &&
    current.entrypoint === "index.js" &&
    JSON.stringify(sorted(current.execute)) === JSON.stringify(execute) &&
    JSON.stringify(sorted(current.scopes)) === JSON.stringify(scopes);

  if (oldDiagnosticConfig || previousPublicConfig) {
    const updateParams = {
      functionId,
      name: "OficioMotor Public Quote",
      runtime: "node-22",
      execute,
      scopes,
      timeout: current.timeout || 20,
      enabled: true,
      logging: true,
      entrypoint: "index.js",
      commands: "npm install",
      description: "Função pública para orçamentos por token e e-mails de confirmação/recuperação com tokens próprios. Sem rotas de CRUD, equipes, estoque ou financeiro.",
    };
    const preserveFields = [
      "events", "schedule", "installationId", "providerRepositoryId",
      "providerBranch", "providerSilentMode", "providerRootDirectory",
      "providerBranches", "providerPaths", "buildSpecification",
      "runtimeSpecification", "deploymentRetention", "interval",
      "providerComments", "providerDeployments", "providerStatuses",
      "emailEnabled",
    ];
    for (const field of preserveFields) {
      if (current[field] !== undefined) updateParams[field] = current[field];
    }
    await adminFunctions.update(updateParams);
    console.log("HEALTH_FUNCTION_REPURPOSED_AS_PUBLIC_QUOTE true");
  } else if (!finalPublicConfig) {
    throw new Error("A Function existente não corresponde ao diagnóstico conhecido nem à configuração pública final. Nenhuma configuração foi sobrescrita.");
  } else {
    console.log("PUBLIC_FUNCTION_CONFIG_ALREADY_OK true");
  }

  const verifiedFunction = await adminFunctions.get({ functionId });
  if (
    JSON.stringify(sorted(verifiedFunction.execute)) !== JSON.stringify(execute) ||
    JSON.stringify(sorted(verifiedFunction.scopes)) !== JSON.stringify(scopes)
  ) {
    throw new Error("Não foi possível verificar as permissões da Function pública.");
  }

  const deployment = await adminFunctions.createDeployment({
    functionId,
    code: InputFile.fromPath(archivePath, "oficiomotor-public.tar.gz"),
    activate: true,
    entrypoint: "index.js",
    commands: "npm install",
  });
  console.log("PUBLIC_DEPLOYMENT_CREATED true");
  console.log("PUBLIC_DEPLOYMENT_ID " + deployment.$id);

  let deploymentStatus = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const currentDeployment = await adminFunctions.getDeployment({
      functionId,
      deploymentId: deployment.$id,
    });
    deploymentStatus = currentDeployment.status;
    if (deploymentStatus === "active" || deploymentStatus === "ready" || deploymentStatus === "failed") break;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
  }
  console.log("PUBLIC_DEPLOYMENT_STATUS " + (deploymentStatus || "unknown"));
  if (deploymentStatus !== "active" && deploymentStatus !== "ready") {
    throw new Error("A implantação pública não ficou pronta.");
  }

  const anonymousClient = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId);
  const anonymousFunctions = new Functions(anonymousClient);

  const health = await anonymousFunctions.createExecution({
    functionId,
    body: "{}",
    async: false,
    xpath: "/health",
    method: "GET",
    headers: {},
  });
  const healthPayload = (() => {
    try { return JSON.parse(health.responseBody || "{}"); } catch { return {}; }
  })();
  console.log("ANONYMOUS_HEALTH_HTTP " + health.responseStatusCode);
  console.log("ANONYMOUS_HEALTH_OK " + (healthPayload.ok === true));

  const malformedQuote = await anonymousFunctions.createExecution({
    functionId,
    body: "{}",
    async: false,
    xpath: "/quote/not-a-token",
    method: "GET",
    headers: {},
  });
  console.log("ANONYMOUS_INVALID_QUOTE_HTTP " + malformedQuote.responseStatusCode);

  const unknownToken = await anonymousFunctions.createExecution({
    functionId,
    body: "{}",
    async: false,
    xpath: "/quote/" + "0".repeat(64),
    method: "GET",
    headers: {},
  });
  console.log("ANONYMOUS_UNKNOWN_QUOTE_HTTP " + unknownToken.responseStatusCode);

  const privateCreateCheck = await anonymousFunctions.createExecution({
    functionId,
    body: JSON.stringify({ nome: "Teste" }),
    async: false,
    xpath: "/onboarding/workshop",
    method: "POST",
    headers: { "content-type": "application/json" },
  });
  console.log("ANONYMOUS_ONBOARDING_HTTP " + privateCreateCheck.responseStatusCode);

  if (health.responseStatusCode !== 200 || healthPayload.ok !== true) {
    throw new Error("A Function pública não respondeu ao teste anônimo de saúde.");
  }
  if (malformedQuote.responseStatusCode !== 404 || unknownToken.responseStatusCode !== 404) {
    throw new Error("A Function pública não validou corretamente os tokens desconhecidos.");
  }
  if (privateCreateCheck.responseStatusCode !== 404) {
    throw new Error("A Function pública respondeu a uma rota administrativa não permitida.");
  }
  console.log("PUBLIC_DEPLOYMENT_VERIFIED true");
}

main().catch((error) => {
  console.error("PUBLIC_DEPLOYMENT_FAILED: " +
    (error instanceof Error ? error.message : "erro desconhecido"));
  process.exitCode = 1;
});
