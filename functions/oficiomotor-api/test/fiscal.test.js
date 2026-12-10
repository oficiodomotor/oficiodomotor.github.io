import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createVerify } from "node:crypto";
import forge from "node-forge";
import {
  buildDpsXml,
  decryptCertificate,
  encryptCertificate,
  fiscalSettings,
  generateDanfsePdf,
  gzipBase64,
  handleFiscalRoute,
  isValidCnpj,
  isValidCpf,
  laborCents,
  parseCertificate,
  signXml,
} from "../src/fiscal.js";

const CNPJ = "11222333000181";
const CPF = "52998224725";
const ENV = {
  NFSE_ATIVA: "true",
  NFSE_AMBIENTE: "restrita",
  NFSE_CERT_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
};
const NOW = new Date("2026-12-10T15:00:00Z");

function fictionalCertificate() {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date("2026-01-01T00:00:00Z");
  cert.validity.notAfter = new Date("2027-01-01T00:00:00Z");
  const attrs = [
    { name: "commonName", value: "OFICINA TESTE:" + CNPJ },
    { name: "serialNumber", value: CNPJ },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], "senha-teste");
  const der = forge.asn1.toDer(asn1).getBytes();
  return { pfx: Buffer.from(der, "binary"), senha: "senha-teste" };
}

class MockTables {
  constructor({ schemaMissing = false } = {}) {
    this.rows = new Map();
    this.schemaMissing = schemaMissing;
    this.pendingOps = [];
    this.listQueries = [];
  }
  table(id) {
    if (this.schemaMissing && id.startsWith("om_")) {
      throw Object.assign(new Error("table not found"), { code: 404, type: "table_not_found" });
    }
    if (!this.rows.has(id)) this.rows.set(id, new Map());
    return this.rows.get(id);
  }
  async listRows({ tableId, queries = [] }) {
    this.listQueries.push({ tableId, queries: queries.map((q) => JSON.parse(q)) });
    let rows = [...this.table(tableId).values()];
    for (const raw of queries) {
      const query = JSON.parse(raw);
      if (query.method === "equal") {
        rows = rows.filter((row) => query.values.includes(row[query.attribute]));
      }
      if (query.method === "orderDesc") {
        rows.sort((a, b) => String(b[query.attribute]).localeCompare(String(a[query.attribute])));
      }
      if (query.method === "limit") rows = rows.slice(0, query.values[0]);
    }
    return { rows };
  }
  async getRow({ tableId, rowId }) {
    const row = this.table(tableId).get(rowId);
    if (!row) throw Object.assign(new Error("row not found"), { code: 404, type: "row_not_found" });
    return row;
  }
  async createRow({ tableId, rowId, data }) {
    const row = { $id: rowId, ...data };
    this.table(tableId).set(rowId, row);
    return row;
  }
  async updateRow({ tableId, rowId, data }) {
    const row = await this.getRow({ tableId, rowId });
    Object.assign(row, data);
    return row;
  }
  async createTransaction() {
    return { $id: "tx-1", status: "pending" };
  }
  async createOperations({ operations }) {
    this.pendingOps = operations;
  }
  async getTransaction() {
    return { $id: "tx-1", status: "pending" };
  }
  async updateTransaction({ commit }) {
    if (!commit) return;
    for (const op of this.pendingOps) {
      if (op.action === "create") await this.createRow(op);
      if (op.action === "update") await this.updateRow(op);
    }
    this.pendingOps = [];
    this.listQueries = [];
  }
}

function profile(overrides = {}) {
  return {
    user: { id: "user-1", papel: "dono" },
    oficina: { id: "office-1", plano: "completo" },
    podeGravar: true,
    ...overrides,
  };
}

async function call(tables, { method, path, body = {}, query = {}, prof = profile(), transport, env = ENV }) {
  let captured = null;
  const json = (_res, _req, payload, status = 200) => {
    captured = { payload, status };
    return captured;
  };
  await handleFiscalRoute({
    req: { method, path, bodyJson: body, query },
    res: {},
    tables,
    profile: prof,
    json,
    transport,
    env,
    now: NOW,
  });
  return captured;
}

function seedOrder(tables) {
  tables.rows.set("6b15fc450003d4ba9d5c", new Map([
    ["os-1", { $id: "os-1", oficina_id: "office-1", status: "entregue", numero: 42 }],
  ]));
  tables.rows.set("6b15fd1f0031a6cb60b8", new Map([
    ["i-1", { $id: "i-1", oficina_id: "office-1", os_id: "os-1", tipo: "servico", descricao: "Revisão completa", quantidade: 1, valor_unitario_centavos: 15000 }],
    ["i-2", { $id: "i-2", oficina_id: "office-1", os_id: "os-1", tipo: "peca", descricao: "Kit relação", quantidade: 1, valor_unitario_centavos: 50000 }],
  ]));
}

async function configuredTables() {
  const tables = new MockTables();
  seedOrder(tables);
  await call(tables, {
    method: "POST",
    path: "/fiscal/config",
    body: {
      cnpj: CNPJ,
      razao_social: "Oficina Teste LTDA",
      regime: "simples",
      codigo_municipio_ibge: "2800308",
      codigo_servico: "140101",
      aliquota_simples: 6,
    },
  });
  const { pfx, senha } = fictionalCertificate();
  const uploaded = await call(tables, {
    method: "POST",
    path: "/fiscal/certificado",
    body: { arquivo_base64: pfx.toString("base64"), senha },
  });
  assert.equal(uploaded.payload.data.certificado.presente, true);
  assert.equal(uploaded.payload.data.cert_cifrado, undefined);
  return tables;
}

const CHAVE = "28003082112223330001810000000000012326120000000001";
function authorizedXml() {
  return (
    '<NFSe xmlns="http://www.sped.fazenda.gov.br/nfse" versao="1.02"><infNFSe>' +
    "<nNFSe>123</nNFSe><chNFSe>" + CHAVE + "</chNFSe>" +
    "<xNome>Oficina Teste LTDA</xNome><CNPJ>" + CNPJ + "</CNPJ>" +
    "<xDescServ>Revisão completa</xDescServ><vServ>150.00</vServ>" +
    "<dCompet>2026-12-10</dCompet></infNFSe></NFSe>"
  );
}

test("valida CPF e CNPJ", () => {
  assert.equal(isValidCnpj(CNPJ), true);
  assert.equal(isValidCnpj("11222333000182"), false);
  assert.equal(isValidCpf(CPF), true);
  assert.equal(isValidCpf("52998224726"), false);
});

test("flag desligada por padrão e ambiente restrito por padrão", () => {
  const settings = fiscalSettings({});
  assert.equal(settings.ativa, false);
  assert.equal(settings.ambiente, "restrita");
  assert.match(settings.baseUrl, /producaorestrita/);
});

test("criptografia do certificado é AES-GCM e amarrada à oficina", () => {
  const encrypted = encryptCertificate({ pfx: Buffer.from("pfx"), senha: "s" }, "office-1", ENV);
  assert.equal(encrypted.cert_cifrado.includes("pfx"), false);
  const decrypted = decryptCertificate(encrypted, "office-1", ENV);
  assert.equal(decrypted.pfx.toString(), "pfx");
  assert.throws(
    () => decryptCertificate(encrypted, "office-2", ENV),
    (error) => error.code === "nfse_certificate_unreadable",
  );
});

test("certificado fictício é lido e o CNPJ do titular é extraído", () => {
  const { pfx, senha } = fictionalCertificate();
  const parsed = parseCertificate(pfx, senha, NOW);
  assert.ok(parsed.cnpjs.includes(CNPJ));
  assert.throws(
    () => parseCertificate(pfx, "errada", NOW),
    (error) => error.code === "invalid_certificate",
  );
});

test("DPS 1.02 leva finNFSe, indDest e só a mão de obra", () => {
  const built = buildDpsXml({
    config: {
      cnpj: CNPJ, razao_social: "Oficina Teste LTDA", regime: "simples",
      reg_ap_trib_sn: "1", reg_esp_trib: "0", codigo_municipio_ibge: "2800308",
      codigo_servico: "140101", aliquota_simples: 6, serie_dps: 1,
    },
    tomador: { documento: CPF, nome: "Cliente & Filho <teste>" },
    descricao: "Revisão completa",
    valorCentavos: 15000,
    serie: 1,
    numero: 7,
    tpAmb: "2",
    now: NOW,
  });
  assert.equal(built.id.length, 45);
  assert.match(built.xml, /versao="1\.02"/);
  assert.match(built.xml, /<finNFSe>0<\/finNFSe>/);
  assert.match(built.xml, /<indDest>0<\/indDest>/);
  assert.match(built.xml, /<vServ>150\.00<\/vServ>/);
  assert.match(built.xml, /Cliente &amp; Filho &lt;teste&gt;/);
  assert.equal(laborCents([
    { tipo: "servico", quantidade: 2, valor_unitario_centavos: 1000 },
    { tipo: "peca", quantidade: 1, valor_unitario_centavos: 9999 },
  ]), 2000);
});

test("assinatura XMLDSig confere digest e RSA-SHA256", () => {
  const { pfx, senha } = fictionalCertificate();
  const parsed = parseCertificate(pfx, senha, NOW);
  const built = buildDpsXml({
    config: {
      cnpj: CNPJ, razao_social: "Oficina Teste LTDA", regime: "mei",
      reg_esp_trib: "0", codigo_municipio_ibge: "2800308", codigo_servico: "140101",
    },
    tomador: { documento: CPF, nome: "Cliente" },
    descricao: "Troca de óleo",
    valorCentavos: 8000,
    serie: 1,
    numero: 1,
    tpAmb: "2",
    now: NOW,
  });
  const signed = signXml(built.xml, built.infDps, built.id, parsed.certificatePem, parsed.privateKeyPem);
  const canonical = built.infDps.replace("<infDPS ", '<infDPS xmlns="http://www.sped.fazenda.gov.br/nfse" ');
  const digest = createHash("sha256").update(canonical, "utf8").digest("base64");
  assert.ok(signed.includes("<DigestValue>" + digest + "</DigestValue>"));
  const signedInfo = signed.match(/<SignedInfo>[\s\S]*?<\/SignedInfo>/)[0]
    .replace("<SignedInfo>", '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">');
  const signatureValue = signed.match(/<SignatureValue>([^<]+)<\/SignatureValue>/)[1];
  const verifier = createVerify("RSA-SHA256");
  verifier.update(signedInfo, "utf8");
  assert.equal(verifier.verify(parsed.certificatePem, signatureValue, "base64"), true);
});

test("DANFSe local é um PDF válido a partir do XML", () => {
  const pdf = generateDanfsePdf(authorizedXml());
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.toString("binary").includes("123"));
});

test("emissão completa com mock: autoriza, guarda XML/PDF e não duplica", async () => {
  const tables = await configuredTables();
  let posts = 0;
  const transport = async ({ method, url, body }) => {
    assert.match(url, /producaorestrita/);
    if (method === "POST") {
      posts += 1;
      assert.ok(body.dpsXmlGZipB64);
      return { status: 201, body: { chaveAcesso: CHAVE, nfseXmlGZipB64: gzipBase64(authorizedXml()) } };
    }
    return { status: 404, body: null };
  };
  const body = { tomador: { documento: CPF, nome: "Cliente Teste" } };
  const first = await call(tables, { method: "POST", path: "/orders/os-1/nfse", body, transport });
  assert.equal(first.payload.data.status, "autorizada");
  assert.equal(first.payload.data.numero_nfse, "123");
  assert.equal(first.payload.data.valor_mao_de_obra_centavos, 15000);
  assert.equal(first.payload.data.xml_autorizado, undefined);
  assert.equal(first.payload.data.tem_xml, true);
  assert.equal(first.payload.data.tem_pdf, true);

  const second = await call(tables, { method: "POST", path: "/orders/os-1/nfse", body, transport });
  assert.equal(second.payload.reutilizada, true);
  assert.equal(posts, 1);

  const arquivo = await call(tables, {
    method: "GET",
    path: "/fiscal/documentos/" + first.payload.data.$id + "/arquivo",
    query: { tipo: "pdf" },
  });
  assert.equal(Buffer.from(arquivo.payload.data.conteudo_base64, "base64").subarray(0, 5).toString(), "%PDF-");

  const cancelled = await call(tables, {
    method: "POST",
    path: "/fiscal/documentos/" + first.payload.data.$id + "/cancelar",
    body: { c_motivo: "1", x_motivo: "Erro na emissão da nota fiscal" },
    transport: async ({ url, body: payload }) => {
      assert.match(url, /\/eventos$/);
      assert.ok(payload.pedidoRegistroEventoXmlGZipB64);
      return { status: 201, body: {} };
    },
  });
  assert.equal(cancelled.payload.data.status, "cancelada");
});

test("estado da OS expõe flags seguras de cadastro e certificado", async () => {
  const semCadastro = new MockTables();
  seedOrder(semCadastro);
  const antes = await call(semCadastro, { method: "GET", path: "/orders/os-1/nfse" });
  assert.equal(antes.payload.data.cadastro_fiscal_pronto, false);
  assert.equal(antes.payload.data.certificado_presente, false);
  assert.equal(antes.payload.data.entregue, true);
  assert.equal(antes.payload.data.valor_mao_de_obra_centavos, 15000);

  const tables = await configuredTables();
  const depois = await call(tables, { method: "GET", path: "/orders/os-1/nfse" });
  assert.equal(depois.payload.data.cadastro_fiscal_pronto, true);
  assert.equal(depois.payload.data.certificado_presente, true);
  assert.equal(JSON.stringify(depois.payload).includes("cert_cifrado"), false);
});

test("rejeição da SEFIN marca o documento e a retentativa usa novo número", async () => {
  const tables = await configuredTables();
  const body = { tomador: { documento: CPF, nome: "Cliente Teste" } };
  await assert.rejects(
    call(tables, {
      method: "POST", path: "/orders/os-1/nfse", body,
      transport: async () => ({ status: 400, body: { erros: [{ codigo: "E0001", mensagem: "Município não aderiu" }] } }),
    }),
    (error) => error.code === "nfse_rejected",
  );
  const status = await call(tables, { method: "GET", path: "/orders/os-1/nfse" });
  assert.equal(status.payload.data.documento.status, "rejeitada");
  assert.equal(status.payload.data.documento.dps_numero, 1);
});

test("falha de transporte não duplica: retentativa consulta a DPS antes", async () => {
  const tables = await configuredTables();
  const body = { tomador: { documento: CPF, nome: "Cliente Teste" } };
  await assert.rejects(
    call(tables, {
      method: "POST", path: "/orders/os-1/nfse", body,
      transport: async () => { throw new Error("network"); },
    }),
    (error) => error.code === "nfse_uncertain",
  );
  const calls = [];
  const retry = await call(tables, {
    method: "POST", path: "/orders/os-1/nfse", body,
    transport: async ({ method }) => {
      calls.push(method);
      if (method === "GET") return { status: 404, body: null };
      return { status: 201, body: { chaveAcesso: CHAVE, nfseXmlGZipB64: gzipBase64(authorizedXml()) } };
    },
  });
  assert.deepEqual(calls, ["GET", "POST"]);
  assert.equal(retry.payload.data.dps_numero, 1);
  assert.equal(retry.payload.data.status, "autorizada");
});

test("gates: flag desligada, funcionário e plano básico são barrados", async () => {
  const tables = await configuredTables();
  const body = { tomador: { documento: CPF, nome: "Cliente" } };
  await assert.rejects(
    call(tables, { method: "POST", path: "/orders/os-1/nfse", body, env: { ...ENV, NFSE_ATIVA: "false" } }),
    (error) => error.code === "nfse_disabled",
  );
  await assert.rejects(
    call(tables, {
      method: "GET", path: "/fiscal/config",
      prof: profile({ user: { id: "u2", papel: "mecanico" } }),
    }),
    (error) => error.code === "owner_required",
  );
  await assert.rejects(
    call(tables, {
      method: "GET", path: "/fiscal/config",
      prof: profile({ oficina: { id: "office-1", plano: "basico" } }),
    }),
    (error) => error.code === "complete_plan_required",
  );
});

test("consulta recusada nas tabelas fiscais vira schema_pronto false, sem erro genérico", async () => {
  const tables = new MockTables();
  seedOrder(tables);
  const original = tables.listRows.bind(tables);
  tables.listRows = async (args) => {
    if (args.tableId.startsWith("om_")) {
      throw Object.assign(new Error("query invalid"), { code: 400, type: "general_query_invalid" });
    }
    return original(args);
  };
  const estado = await call(tables, { method: "GET", path: "/orders/os-1/nfse" });
  assert.equal(estado.payload.data.schema_pronto, false);
  assert.equal(estado.payload.data.entregue, true);
});

test("schema ausente é fail-closed com mensagem clara", async () => {
  const tables = new MockTables({ schemaMissing: true });
  seedOrder(tables);
  const config = await call(tables, { method: "GET", path: "/fiscal/config" });
  assert.equal(config.payload.data.schema_pronto, false);
  await assert.rejects(
    call(tables, {
      method: "POST", path: "/fiscal/config",
      body: { cnpj: CNPJ, razao_social: "X", codigo_municipio_ibge: "2800308" },
    }),
    (error) => error.code === "nfse_schema_not_configured",
  );
});

test("GET da OS consulta itens por os_id (schema real) e documentos por ordem_servico_id", async () => {
  const tables = new MockTables();
  seedOrder(tables);
  const estado = await call(tables, { method: "GET", path: "/orders/os-1/nfse" });
  assert.equal(estado.payload.data.schema_pronto, true);
  assert.equal(estado.payload.data.valor_mao_de_obra_centavos, 15000);
  const itens = tables.listQueries.find((q) => q.tableId === "6b15fd1f0031a6cb60b8");
  assert.deepEqual(
    itens.queries.filter((q) => q.method === "equal").map((q) => q.attribute),
    ["oficina_id", "os_id"],
  );
  const docs = tables.listQueries.find((q) => q.tableId === "om_documentos_fiscais");
  assert.deepEqual(
    docs.queries.filter((q) => q.method === "equal").map((q) => q.attribute),
    ["oficina_id", "ordem_servico_id"],
  );
});

test("general_query_invalid em qualquer consulta do GET vira schema_pronto false", async () => {
  const tables = new MockTables();
  seedOrder(tables);
  const original = tables.listRows.bind(tables);
  tables.listRows = async (args) => {
    if (args.tableId === "6b15fd1f0031a6cb60b8") {
      throw Object.assign(new Error("query invalid"), { code: 400, type: "general_query_invalid" });
    }
    return original(args);
  };
  const estado = await call(tables, { method: "GET", path: "/orders/os-1/nfse" });
  assert.equal(estado.payload.data.schema_pronto, false);
});
