import { access, readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Client, Functions } from "../functions/oficiomotor-api/node_modules/node-appwrite/dist/index.mjs";
import { InputFile } from "../functions/oficiomotor-api/node_modules/node-appwrite/dist/inputFile.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const envPath = resolve(root, ".env");
const archivePath = resolve(
  process.env.TEMP || "C:\\Users\\iaras\\AppData\\Local\\Temp",
  "oficiomotor-api.tar.gz",
);

const endpoint = "https://nyc.cloud.appwrite.io/v1";
const projectId = "6b15f1490026afaa0c2c";
const functionId = "oficiomotor-api";
const requiredScopes = ["rows.read", "rows.write", "teams.read", "teams.write", "users.read", "users.write"];
const requiredExecute = ["users"];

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
    ) value = value.slice(1, -1);
    values[match[1]] = value;
  }
  return values;
}

function sorted(values) {
  return [...(values || [])].sort();
}

async function main() {
  await access(archivePath);
  const archiveStats = await (await import("node:fs/promises")).stat(archivePath);
  if (archiveStats.size < 300 || archiveStats.size > 10 * 1024 * 1024) {
    throw new Error("O pacote de implantação tem tamanho inesperado.");
  }

  if (!process.argv.includes("--deploy")) {
    console.log("PACKAGE_READY true");
    console.log("PACKAGE_BYTES " + archiveStats.size);
    console.log("FUNCTION_ID " + functionId);
    console.log("RUNTIME node-22");
    console.log("EXECUTE users (backend privado; orçamentos públicos ficam em função separada)");
    console.log("SCOPES " + requiredScopes.join(","));
    console.log("Nenhuma alteração foi enviada. Use --deploy para publicar.");
    return;
  }

  const env = parseEnv(await readFile(envPath, "utf8"));
  const apiKey = env.APPWRITE_BACKEND_ADMIN_KEY;
  if (!apiKey) {
    throw new Error("Configure APPWRITE_BACKEND_ADMIN_KEY no .env local.");
  }

  const client = new Client()
    .setEndpoint(endpoint)
    .setProject(projectId)
    .setKey(apiKey);
  const functions = new Functions(client);

  let current = null;
  try {
    current = await functions.get({ functionId });
  } catch (error) {
    if (Number(error?.code) !== 404) throw error;
  }

  if (!current) {
    await functions.create({
      functionId,
      name: "OficioMotor API",
      runtime: "node-22",
      execute: requiredExecute,
      timeout: 30,
      enabled: true,
      logging: true,
      entrypoint: "index.js",
      commands: "npm install",
      scopes: requiredScopes,
      description: "API privada do Ofício do Motor. Todas as rotas exigem usuário Appwrite autenticado e vínculo válido à oficina.",
    });
    console.log("FUNCTION_CREATED true");
  } else {
    const currentExecute = sorted(current.execute);
    const currentScopes = sorted(current.scopes);
    const legacyScopes = ["rows.read", "rows.write", "teams.write"];
    const stableConfigMatches =
      current.runtime === "node-22" &&
      current.enabled === true &&
      current.entrypoint === "index.js" &&
      JSON.stringify(currentScopes) === JSON.stringify(requiredScopes);
    const recognizedLegacyConfig =
      current.runtime === "node-22" &&
      current.enabled === true &&
      current.entrypoint === "index.js" &&
      JSON.stringify(currentExecute) === JSON.stringify(requiredExecute) &&
      JSON.stringify(currentScopes) === JSON.stringify(legacyScopes);

    if (recognizedLegacyConfig) {
      const updateParams = {
        functionId,
        name: "OficioMotor API",
        runtime: current.runtime,
        execute: requiredExecute,
        timeout: current.timeout || 30,
        enabled: true,
        logging: current.logging !== false,
        entrypoint: "index.js",
        commands: current.commands || "npm install",
        scopes: requiredScopes,
        description: "API privada do Ofício do Motor. Rotas autenticadas, identidade de funcionários, cobrança e administração com autorização por servidor.",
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
      await functions.update(updateParams);
      console.log("FUNCTION_SCOPES_UPGRADED true");
    } else if (!stableConfigMatches) {
      throw new Error(
        "Runtime, status, entrypoint ou scopes divergentes e não reconhecidos. Nenhuma configuração foi sobrescrita.",
      );
    } else {
      console.log("FUNCTION_EXISTS_CONFIG_OK true");
    }

    if (JSON.stringify(currentExecute) !== JSON.stringify(requiredExecute)) {
      throw new Error("Execute access divergente e não reconhecido. Nenhuma configuração foi sobrescrita.");
    }
  }

  const deployment = await functions.createDeployment({
    functionId,
    code: InputFile.fromPath(archivePath, "oficiomotor-api.tar.gz"),
    activate: true,
    entrypoint: "index.js",
    commands: "npm install",
  });

  console.log("DEPLOYMENT_CREATED true");
  console.log("DEPLOYMENT_ID " + deployment.$id);

  let deploymentState = null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const state = await functions.getDeployment({
      functionId,
      deploymentId: deployment.$id,
    });
    deploymentState = state.status;
    if (deploymentState === "active" || deploymentState === "ready" || deploymentState === "failed") break;
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 2000));
  }

  console.log("DEPLOYMENT_STATUS " + (deploymentState || "unknown"));
  if (deploymentState !== "active" && deploymentState !== "ready") {
    throw new Error("A implantação não ficou pronta. Consulte os logs no Appwrite Console.");
  }

  // "ready" means built but not necessarily active. Confirm the new version is
  // the one that actually serves requests before running smoke tests.
  const beforeActivation = await functions.get({ functionId });
  if (beforeActivation.deploymentId !== deployment.$id) {
    console.log("ACTIVATING_DEPLOYMENT true");
    await functions.updateFunctionDeployment({
      functionId,
      deploymentId: deployment.$id,
    });
  }
  const activeFunction = await functions.get({ functionId });
  console.log("ACTIVE_DEPLOYMENT_ID " + activeFunction.deploymentId);
  console.log("FUNCTION_LIVE " + activeFunction.live);
  if (activeFunction.deploymentId !== deployment.$id || activeFunction.live !== true) {
    throw new Error("A nova implantação foi compilada, mas não ficou ativa. A versão anterior foi preservada.");
  }

  const health = await functions.createExecution({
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

  console.log("HEALTH_HTTP " + health.responseStatusCode);
  console.log("HEALTH_OK " + (healthPayload.ok === true));

  const protectedChecks = await Promise.all(
    ["/session", "/clients", "/finance", "/admin/access", "/admin/offices"].map((xpath) =>
      functions.createExecution({
        functionId,
        body: "{}",
        async: false,
        xpath,
        method: "GET",
        headers: {},
      }),
    ),
  );

  console.log("NO_JWT_SESSION_HTTP " + protectedChecks[0].responseStatusCode);
  console.log("NO_JWT_CLIENTS_HTTP " + protectedChecks[1].responseStatusCode);
  console.log("NO_JWT_FINANCE_HTTP " + protectedChecks[2].responseStatusCode);
  console.log("NO_JWT_ADMIN_ACCESS_HTTP " + protectedChecks[3].responseStatusCode);
  console.log("NO_JWT_ADMIN_OFFICES_HTTP " + protectedChecks[4].responseStatusCode);

  if (health.responseStatusCode !== 200 || healthPayload.ok !== true) {
    throw new Error("A rota /health não passou no teste de implantação.");
  }
  if (protectedChecks.some((item) => item.responseStatusCode !== 401)) {
    throw new Error("Uma rota da Function privada não recusou corretamente a chamada sem JWT.");
  }

  console.log("DEPLOYMENT_VERIFIED true");
}

main().catch((error) => {
  console.error(
    "DEPLOYMENT_FAILED: " +
    (error instanceof Error ? error.message : "erro desconhecido"),
  );
  process.exitCode = 1;
});
