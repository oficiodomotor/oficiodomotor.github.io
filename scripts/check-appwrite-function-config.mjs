import { readFile } from "node:fs/promises";
import { Client, Functions } from "../functions/oficiomotor-api/node_modules/node-appwrite/dist/index.mjs";

const envText = await readFile("C:\\Users\\iaras\\oficina-moto\\.env", "utf8");
const line = envText.split(/\r?\n/).find((item) => item.startsWith("APPWRITE_BACKEND_ADMIN_KEY="));
const key = line ? line.slice("APPWRITE_BACKEND_ADMIN_KEY=".length).trim().replace(/^["']|["']$/g, "") : "";
if (!key) throw new Error("Temporary admin key missing");

const client = new Client()
  .setEndpoint("https://nyc.cloud.appwrite.io/v1")
  .setProject("6b15f1490026afaa0c2c")
  .setKey(key);
const functions = new Functions(client);

const targets = [
  ["MAIN_PRIVATE_API", "oficiomotor-api"],
  ["PUBLIC_QUOTE_FUNCTION", "6b1606ad001a04e06e14"],
];
for (const [label, functionId] of targets) {
  const fn = await functions.get({ functionId });
  console.log(label, JSON.stringify({
    id: fn.$id,
    name: fn.name,
    runtime: fn.runtime,
    enabled: fn.enabled,
    execute: [...(fn.execute || [])].sort(),
    scopes: [...(fn.scopes || [])].sort(),
    entrypoint: fn.entrypoint,
    deploymentId: fn.deploymentId,
    latestDeploymentStatus: fn.latestDeploymentStatus,
  }));
}
