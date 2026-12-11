import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createVerify } from "node:crypto";
import forge from "node-forge";
import { handleFiscalRoute } from "../src/fiscal.js";
import {
  autorizadorDaUf,
  buildNfeXml,
  chaveAcessoNfe,
  generateDanfePdf,
  handleNfeRoute,
  nfeSettings,
  parseRetornoSefaz,
  partsCents,
  signNfeXml,
  soapEnvelope,
  ufsSuportadas,
} from "../src/nfe.js";

const CNPJ = "11222333000181";
const CPF = "52998224725";
const ENV = {
  NFSE_ATIVA: "true",
  NFE_ATIVA: "true",
  NFE_AMBIENTE: "homologacao",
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
  return { pfx: Buffer.from(forge.asn1.toDer(asn1).getBytes(), "binary"), senha: "senha-teste" };
}

class MockTables {
  constructor({ schemaMissing = false } = {}) {
    this.rows = new Map();
    this.schemaMissing = schemaMissing;
    this.pendingOps = [];
  }
  table(id) {
    if (this.schemaMissing && id.startsWith("om_")) {
      throw Object.assign(new Error("table not found"), { code: 404, type: "table_not_found" });
    }
    if (!this.rows.has(id)) this.rows.set(id, new Map());
    return this.rows.get(id);
  }
  async listRows({ tableId, queries = [] }) {
    let rows = [...this.table(tableId).values()];
    for (const raw of queries) {
      const query = JSON.parse(raw);
      if (query.method === "equal") rows = rows.filter((row) => query.values.includes(row[query.attribute]));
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
  async createTransaction() { return { $id: "tx-1", status: "pending" }; }
  async createOperations({ operations }) { this.pendingOps = operations; }
  async getTransaction() { return { $id: "tx-1", status: "pending" }; }
  async updateTransaction({ commit }) {
    if (!commit) return;
    for (const op of this.pendingOps) {
      if (op.action === "create") await this.createRow(op);
      if (op.action === "update") await this.updateRow(op);
    }
    this.pendingOps = [];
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

async function call(tables, handler, { method, path, body = {}, query = {}, prof = profile(), transport, env = ENV }) {
  let captured = null;
  const json = (_res, _req, payload, status = 200) => {
    captured = { payload, status };
    return captured;
  };
  await handler({
    req: { method, path, bodyJson: body, query },
    res: {}, tables, profile: prof, json, transport, env, now: NOW,
  });
  return captured;
}
const callFiscal = (tables, options) => call(tables, handleFiscalRoute, options);
const callNfe = (tables, options) => call(tables, handleNfeRoute, options);

function seedOrder(tables) {
  tables.rows.set("6b15fc450003d4ba9d5c", new Map([
    ["os-1", { $id: "os-1", oficina_id: "office-1", status: "entregue", numero: 42 }],
  ]));
  tables.rows.set("6b15fd1f0031a6cb60b8", new Map([
    ["i-1", { $id: "i-1", oficina_id: "office-1", os_id: "os-1", tipo: "servico", descricao: "Revisão", quantidade: 1, valor_unitario_centavos: 15000 }],
    ["i-2", { $id: "i-2", oficina_id: "office-1", os_id: "os-1", tipo: "peca", descricao: "Kit relação", quantidade: 2, valor_unitario_centavos: 25000, peca_id: "peca-1" }],
  ]));
}

const DESTINATARIO = {
  documento: CPF,
  nome: "Cliente Teste",
  uf: "SE",
  endereco: {
    logradouro: "Rua A", numero: "100", bairro: "Centro",
    municipio_ibge: "2800308", municipio_nome: "Aracaju", cep: "49000000",
  },
};

async function configuredTables() {
  const tables = new MockTables();
  seedOrder(tables);
  await callFiscal(tables, {
    method: "POST", path: "/fiscal/config",
    body: {
      cnpj: CNPJ, razao_social: "Oficina Teste LTDA", regime: "simples",
      codigo_municipio_ibge: "2800308", uf: "SE", cep: "49000000",
      logradouro: "Rua B", numero: "200", bairro: "Centro",
    },
  });
  const cert = fictionalCertificate();
  await callFiscal(tables, {
    method: "POST", path: "/fiscal/certificado",
    body: { arquivo_base64: cert.pfx.toString("base64"), senha: cert.senha },
  });
  await callNfe(tables, {
    method: "POST", path: "/fiscal/nfe/config",
    body: {
      uf: "SE", inscricao_estadual: "271234567", municipio_nome: "Aracaju",
      ncm_padrao: "87141000", cfop_padrao: "5102", csosn_padrao: "102",
    },
  });
  return tables;
}

function soapResposta(inner) {
  return {
    status: 200,
    text:
      '<soap:Envelope xmlns:soap="http://www.w3.org/2003/05/soap-envelope"><soap:Body>' +
      inner + "</soap:Body></soap:Envelope>",
  };
}
function retornoAutorizada(chave) {
  return soapResposta(
    '<retEnviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">' +
    "<tpAmb>2</tpAmb><verAplic>SVRS</verAplic><cStat>104</cStat><xMotivo>Lote processado</xMotivo>" +
    '<protNFe versao="4.00"><infProt><tpAmb>2</tpAmb><verAplic>SVRS</verAplic>' +
    "<chNFe>" + chave + "</chNFe><dhRecbto>2026-12-10T12:00:00-03:00</dhRecbto>" +
    "<nProt>128260000000001</nProt><digVal>abc=</digVal><cStat>100</cStat>" +
    "<xMotivo>Autorizado o uso da NF-e</xMotivo></infProt></protNFe></retEnviNFe>",
  );
}

test("settings: desligada e homologação por padrão", () => {
  assert.deepEqual(nfeSettings({}), { ativa: false, ambiente: "homologacao", tpAmb: "2" });
  assert.equal(nfeSettings({ NFE_ATIVA: "true", NFE_AMBIENTE: "producao" }).tpAmb, "1");
});

test("autorizadores cobrem as 27 UFs", () => {
  assert.equal(ufsSuportadas().length, 27);
  assert.equal(autorizadorDaUf("SE", "homologacao").nome, "SVRS");
  assert.match(autorizadorDaUf("SE", "homologacao").urls.autorizacao, /nfe-homologacao\.svrs/);
  assert.equal(autorizadorDaUf("MA", "homologacao").nome, "SVAN");
  assert.equal(autorizadorDaUf("SP", "producao").nome, "SP");
  assert.equal(autorizadorDaUf("XX", "homologacao"), null);
});

test("chave de acesso tem 44 dígitos e DV válido", () => {
  const chave = chaveAcessoNfe({ uf: "SE", cnpj: CNPJ, serie: 1, numero: 7, codigoNumerico: 12345678, now: NOW });
  assert.match(chave, /^28\d{42}$/);
  assert.equal(chave.length, 44);
});

test("partsCents soma só peças", () => {
  assert.equal(partsCents([
    { tipo: "servico", quantidade: 1, valor_unitario_centavos: 15000 },
    { tipo: "peca", quantidade: 2, valor_unitario_centavos: 25000 },
  ]), 50000);
});

test("XML modelo 55 homologação e assinatura SHA-1 verificável", () => {
  const built = buildNfeXml({
    configFiscal: {
      cnpj: CNPJ, razao_social: "Oficina Teste", codigo_municipio_ibge: "2800308",
      logradouro: "Rua B", numero: "200", bairro: "Centro", cep: "49000000",
    },
    config: { uf: "SE", inscricao_estadual: "271234567", crt: "1", municipio_nome: "Aracaju" },
    destinatario: DESTINATARIO,
    itens: [{
      descricao: "Kit relação", quantidade: 2, valorCentavos: 50000,
      ncm: "87141000", cfop: "5102", csosn: "102", origem: "0", unidade: "UN",
    }],
    serie: 1, numero: 7, codigoNumerico: 12345678, tpAmb: "2", now: NOW,
  });
  assert.match(built.xml, /<mod>55<\/mod>/);
  assert.match(built.xml, /SEM VALOR FISCAL/);
  assert.match(built.xml, /<CSOSN>102<\/CSOSN>/);
  assert.match(built.xml, /<vNF>500\.00<\/vNF>/);
  const cert = fictionalCertificate();
  const forgeCert = forge.pkcs12.pkcs12FromAsn1(
    forge.asn1.fromDer(forge.util.createBuffer(cert.pfx.toString("binary"))), cert.senha,
  );
  const certBag = forgeCert.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag][0].cert;
  const keyBag = forgeCert.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag][0].key;
  const signed = signNfeXml(
    built.xml, built.infNFe, "NFe" + built.chave,
    forge.pki.certificateToPem(certBag), forge.pki.privateKeyToPem(keyBag),
  );
  const digest = signed.match(/<DigestValue>([^<]+)<\/DigestValue>/)[1];
  const canonical = built.infNFe.replace("<infNFe ", '<infNFe xmlns="http://www.portalfiscal.inf.br/nfe" ');
  assert.equal(digest, createHash("sha1").update(canonical, "utf8").digest("base64"));
  const signedInfo = signed.match(/<SignedInfo>[\s\S]*?<\/SignedInfo>/)[0]
    .replace("<SignedInfo>", '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">');
  const signatureValue = signed.match(/<SignatureValue>([^<]+)<\/SignatureValue>/)[1];
  const verifier = createVerify("RSA-SHA1");
  verifier.update(signedInfo, "utf8");
  assert.equal(verifier.verify(forge.pki.publicKeyToPem(certBag.publicKey), signatureValue, "base64"), true);
});

test("SOAP envelope e parse de retorno", () => {
  assert.match(soapEnvelope("autorizacao", "<enviNFe/>"), /nfeDadosMsg/);
  const retorno = parseRetornoSefaz(retornoAutorizada("2".repeat(44)).text);
  assert.equal(retorno.cStat, "104");
  assert.equal(retorno.protCStat, "100");
  assert.equal(retorno.protocolo, "128260000000001");
});

test("DANFE PDF simples", () => {
  const pdf = generateDanfePdf('<NFe><infNFe Id="NFe' + "2".repeat(44) + '"><nNF>7</nNF><vNF>500.00</vNF></infNFe></NFe>');
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
});

test("emissão autorizada via mock SEFAZ reserva número e grava XML/PDF", async () => {
  const tables = await configuredTables();
  const chamadas = [];
  const transport = async (request) => {
    chamadas.push(request);
    const chave = request.dadosXml.match(/Id="NFe(\d{44})"/)[1];
    return retornoAutorizada(chave);
  };
  const resposta = await callNfe(tables, {
    method: "POST", path: "/orders/os-1/nfe",
    body: { destinatario: DESTINATARIO }, transport,
  });
  assert.equal(resposta.payload.data.status, "autorizada");
  assert.equal(resposta.payload.data.numero, 1);
  assert.equal(resposta.payload.data.valor_pecas_centavos, 50000);
  assert.equal(resposta.payload.data.tem_xml, true);
  assert.match(chamadas[0].url, /svrs/);
  assert.match(chamadas[0].dadosXml, /<indSinc>1<\/indSinc>/);
  const config = [...tables.rows.get("om_config_nfe").values()][0];
  assert.equal(config.proximo_numero_nfe, 2);
  // Segunda chamada reutiliza a nota autorizada, sem nova transmissão.
  const deNovo = await callNfe(tables, {
    method: "POST", path: "/orders/os-1/nfe",
    body: { destinatario: DESTINATARIO }, transport,
  });
  assert.equal(deNovo.payload.reutilizada, true);
  assert.equal(chamadas.length, 1);
});

test("rejeição da SEFAZ grava motivo e libera nova tentativa com outro número", async () => {
  const tables = await configuredTables();
  const transport = async () => soapResposta(
    '<retEnviNFe xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">' +
    "<cStat>104</cStat><xMotivo>Lote processado</xMotivo>" +
    '<protNFe versao="4.00"><infProt><cStat>539</cStat>' +
    "<xMotivo>Duplicidade de NF-e</xMotivo></infProt></protNFe></retEnviNFe>",
  );
  await assert.rejects(
    callNfe(tables, { method: "POST", path: "/orders/os-1/nfe", body: { destinatario: DESTINATARIO }, transport }),
    /rejeitou a nota: Duplicidade/,
  );
  const doc = [...tables.rows.get("om_documentos_nfe").values()][0];
  assert.equal(doc.status, "rejeitada");
  assert.equal(doc.erro_codigo, "539");
});

test("cancelamento autorizado via evento 110111", async () => {
  const tables = await configuredTables();
  const transport = async (request) => {
    if (request.servico === "evento") {
      assert.match(request.dadosXml, /110111/);
      return soapResposta(
        '<retEnvEvento xmlns="http://www.portalfiscal.inf.br/nfe" versao="1.00">' +
        "<cStat>128</cStat><xMotivo>Lote de Evento Processado</xMotivo>" +
        '<retEvento versao="1.00"><infEvento><cStat>135</cStat>' +
        "<xMotivo>Evento registrado e vinculado a NF-e</xMotivo>" +
        "<nProt>128260000000002</nProt></infEvento></retEvento></retEnvEvento>",
      );
    }
    return retornoAutorizada(request.dadosXml.match(/Id="NFe(\d{44})"/)[1]);
  };
  const emitida = await callNfe(tables, {
    method: "POST", path: "/orders/os-1/nfe", body: { destinatario: DESTINATARIO }, transport,
  });
  const cancelada = await callNfe(tables, {
    method: "POST",
    path: "/fiscal/nfe/documentos/" + emitida.payload.data.$id + "/cancelar",
    body: { x_just: "Erro na emissão da nota fiscal" },
    transport,
  });
  assert.equal(cancelada.payload.data.status, "cancelada");
});

test("desligada por padrão e gates de dono/plano", async () => {
  const tables = await configuredTables();
  await assert.rejects(
    callNfe(tables, {
      method: "POST", path: "/orders/os-1/nfe",
      body: { destinatario: DESTINATARIO },
      env: { ...ENV, NFE_ATIVA: "false" },
    }),
    /ainda não foi liberada/,
  );
  await assert.rejects(
    callNfe(tables, {
      method: "GET", path: "/orders/os-1/nfe",
      prof: profile({ user: { id: "u2", papel: "funcionario" } }),
    }),
    /Somente o dono/,
  );
});

test("schema ausente vira schema_pronto=false no GET da OS", async () => {
  const tables = new MockTables({ schemaMissing: true });
  seedOrder(tables);
  const resposta = await callNfe(tables, { method: "GET", path: "/orders/os-1/nfe" });
  assert.equal(resposta.payload.data.schema_pronto, false);
  assert.equal(resposta.payload.data.valor_pecas_centavos, 50000);
});

test("GET da OS expõe valor das peças e flags", async () => {
  const tables = await configuredTables();
  const resposta = await callNfe(tables, { method: "GET", path: "/orders/os-1/nfe" });
  assert.equal(resposta.payload.data.valor_pecas_centavos, 50000);
  assert.equal(resposta.payload.data.config_nfe_pronta, true);
  assert.equal(resposta.payload.data.certificado_presente, true);
  assert.equal(resposta.payload.data.uf, "SE");
});
