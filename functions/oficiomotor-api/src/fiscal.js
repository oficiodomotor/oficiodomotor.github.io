import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createSign,
  randomBytes,
} from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import https from "node:https";
import forge from "node-forge";
import { ID, Query } from "node-appwrite";
import { hasCompleteAccess } from "./domain.js";

// NFS-e Nacional direta ao Gov (SEFIN), leiaute 1.02 (NT009).
// Desligada por padrão: só emite com NFSE_ATIVA=true, schema criado no
// Appwrite e certificado A1 da oficina. Ambiente padrão: produção restrita.
// O certificado e a senha nunca aparecem em log, resposta ou exportação:
// ficam cifrados com AES-256-GCM (chave em NFSE_CERT_ENCRYPTION_KEY).

export const FISCAL_DB = "6b15f77b001bcdeef805";
export const FISCAL_TABLES = Object.freeze({
  config: "om_config_fiscal",
  documentos: "om_documentos_fiscais",
  eventos: "om_eventos_fiscais",
});
const T_ORDENS = "6b15fc450003d4ba9d5c";
const T_ITENS = "6b15fd1f0031a6cb60b8";
const NS = "http://www.sped.fazenda.gov.br/nfse";
const VERSAO = "1.02";
const VER_APLIC = "OficioMotor1.0";
const MAX_CERT_BYTES = 128 * 1024;

export function fiscalSettings(env = process.env) {
  const ativa = ["true", "1", "sim"].includes(
    String(env.NFSE_ATIVA ?? "").trim().toLowerCase(),
  );
  const producao =
    String(env.NFSE_AMBIENTE ?? "").trim().toLowerCase() === "producao";
  return {
    ativa,
    ambiente: producao ? "producao" : "restrita",
    tpAmb: producao ? "1" : "2",
    baseUrl: producao
      ? "https://sefin.nfse.gov.br/SefinNacional/v2"
      : "https://sefin.producaorestrita.nfse.gov.br/SefinNacional",
  };
}

export function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code });
}

export function ownerCheck(profile) {
  if (profile.user.papel !== "dono") {
    fail(403, "owner_required", "Somente o dono da oficina pode acessar a nota fiscal.");
  }
}

export function completePlanCheck(profile) {
  if (!hasCompleteAccess(profile.oficina)) {
    fail(403, "complete_plan_required", "A NFS-e faz parte do Plano Completo. Faça upgrade para usar este recurso.");
  }
}

export function digits(value) {
  return String(value ?? "").replace(/\D/g, "");
}

export function isValidCnpj(value) {
  const cnpj = digits(value);
  if (cnpj.length !== 14 || /^(\d)\1+$/.test(cnpj)) return false;
  const check = (length) => {
    let sum = 0;
    let weight = length - 7;
    for (let i = 0; i < length; i += 1) {
      sum += Number(cnpj[i]) * weight;
      weight = weight === 2 ? 9 : weight - 1;
    }
    const rest = sum % 11;
    return (rest < 2 ? 0 : 11 - rest) === Number(cnpj[length]);
  };
  return check(12) && check(13);
}

export function isValidCpf(value) {
  const cpf = digits(value);
  if (cpf.length !== 11 || /^(\d)\1+$/.test(cpf)) return false;
  const check = (length) => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(cpf[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return (rest === 10 ? 0 : rest) === Number(cpf[length]);
  };
  return check(9) && check(10);
}

export function requiredText(value, label, max) {
  const text = String(value ?? "").trim();
  if (!text) fail(422, "validation_error", label + " é obrigatório.");
  if (text.length > max) fail(422, "validation_error", label + " excede o limite.");
  return text;
}

export function optionalText(value, max) {
  const text = String(value ?? "").trim();
  if (!text) return null;
  if (text.length > max) fail(422, "validation_error", "Texto excede o limite permitido.");
  return text;
}

function optionalPercent(value, label) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(String(value).replace(",", "."));
  if (!Number.isFinite(number) || number < 0 || number > 100) {
    fail(422, "validation_error", label + " inválida.");
  }
  return Math.round(number * 100) / 100;
}

export function parseBody(req) {
  if (
    typeof req.bodyText === "string" &&
    Buffer.byteLength(req.bodyText, "utf8") > 2 * 1024 * 1024
  ) {
    fail(413, "body_too_large", "Corpo da solicitação muito grande.");
  }
  if (req.bodyJson && typeof req.bodyJson === "object" && !Array.isArray(req.bodyJson)) {
    return req.bodyJson;
  }
  if (typeof req.bodyText !== "string" || !req.bodyText) return {};
  try {
    const parsed = JSON.parse(req.bodyText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      fail(400, "invalid_json", "O corpo deve ser um objeto JSON.");
    }
    return parsed;
  } catch (error) {
    if (error?.code) throw error;
    fail(400, "invalid_json", "JSON inválido.");
  }
}

export function isSchemaMissing(error) {
  return (
    Number(error?.code) === 404 ||
    ["table_not_found", "collection_not_found", "attribute_not_found"].includes(error?.type) ||
    // Consulta recusada nas tabelas fiscais (índice/coluna divergente) ou
    // chave do servidor sem acesso a elas: é problema de schema/configuração,
    // não erro genérico para o dono da oficina.
    ["general_query_invalid", "general_unauthorized_scope", "user_unauthorized"].includes(
      error?.type,
    ) ||
    String(error?.type ?? "").startsWith("database_")
  );
}

function schemaFail() {
  fail(
    503,
    "nfse_schema_not_configured",
    "Ainda estamos preparando a emissão de notas neste sistema. Não precisa fazer nada agora: tente de novo mais tarde.",
  );
}

export async function fiscalCall(operation) {
  try {
    return await operation();
  } catch (error) {
    if (isSchemaMissing(error)) schemaFail();
    throw error;
  }
}

// ---------- certificado A1: leitura e criptografia em repouso ----------

function encryptionKey(env = process.env) {
  const raw = String(env.NFSE_CERT_ENCRYPTION_KEY ?? "").trim();
  let key = null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) key = Buffer.from(raw, "hex");
  else if (raw) {
    try {
      const decoded = Buffer.from(raw, "base64");
      if (decoded.length === 32) key = decoded;
    } catch {
      key = null;
    }
  }
  if (!key || key.length !== 32) {
    fail(
      503,
      "nfse_encryption_not_configured",
      "A chave de criptografia do certificado (NFSE_CERT_ENCRYPTION_KEY) não está configurada na Function.",
    );
  }
  return key;
}

export function encryptCertificate({ pfx, senha }, officeId, env = process.env) {
  const key = encryptionKey(env);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from("nfse-cert:" + officeId, "utf8"));
  const plaintext = Buffer.from(
    JSON.stringify({ pfx_base64: pfx.toString("base64"), senha }),
    "utf8",
  );
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    cert_cifrado: ciphertext.toString("base64"),
    cert_iv: iv.toString("base64"),
    cert_tag: cipher.getAuthTag().toString("base64"),
    cert_versao_chave: 1,
  };
}

export function decryptCertificate(config, officeId, env = process.env) {
  const key = encryptionKey(env);
  try {
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      Buffer.from(config.cert_iv, "base64"),
    );
    decipher.setAAD(Buffer.from("nfse-cert:" + officeId, "utf8"));
    decipher.setAuthTag(Buffer.from(config.cert_tag, "base64"));
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(config.cert_cifrado, "base64")),
      decipher.final(),
    ]);
    const parsed = JSON.parse(plaintext.toString("utf8"));
    return { pfx: Buffer.from(parsed.pfx_base64, "base64"), senha: parsed.senha };
  } catch {
    fail(503, "nfse_certificate_unreadable", "Não foi possível ler o certificado guardado. Envie o certificado novamente.");
  }
}

// Lê o .pfx/.p12 com node-forge (sem binário nativo): valida senha, validade
// e o CNPJ do titular (serialNumber do e-CNPJ ICP-Brasil ou SAN).
export function parseCertificate(pfx, senha, now = new Date()) {
  let certificate = null;
  let privateKey = null;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary")));
    const pkcs12 = forge.pkcs12.pkcs12FromAsn1(asn1, senha);
    const certBags = pkcs12.getBags({ bagType: forge.pki.oids.certBag })[
      forge.pki.oids.certBag
    ] || [];
    const keyBags =
      pkcs12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
        forge.pki.oids.pkcs8ShroudedKeyBag
      ] ||
      pkcs12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ||
      [];
    certificate = certBags[0]?.cert ?? null;
    privateKey = keyBags[0]?.key ?? null;
  } catch {
    fail(422, "invalid_certificate", "Não foi possível abrir o certificado. Confira o arquivo .pfx/.p12 e a senha.");
  }
  if (!certificate || !privateKey) {
    fail(422, "invalid_certificate", "O arquivo não contém certificado e chave privada de um A1.");
  }
  const { notBefore, notAfter } = certificate.validity;
  if (now < notBefore) fail(422, "certificate_not_yet_valid", "O certificado ainda não está válido.");
  if (now > notAfter) fail(422, "certificate_expired", "O certificado está vencido. Renove o A1 e envie novamente.");

  const candidates = new Set();
  for (const attr of certificate.subject.attributes) {
    const value = digits(attr.value);
    if (value.length === 14) candidates.add(value);
    const embedded = String(attr.value ?? "").match(/\d{14}/g) || [];
    embedded.forEach((item) => candidates.add(item));
  }
  const san = certificate.getExtension("subjectAltName");
  for (const alt of san?.altNames ?? []) {
    const embedded = String(alt.value ?? "").match(/\d{14}/g) || [];
    embedded.forEach((item) => candidates.add(item));
  }
  const pem = forge.pki.certificateToPem(certificate);
  const fingerprint = createHash("sha256")
    .update(Buffer.from(pem.replace(/-----[^-]+-----/g, "").replace(/\s/g, ""), "base64"))
    .digest("hex");
  return {
    cnpjs: [...candidates],
    validadeInicio: notBefore.toISOString(),
    validadeFim: notAfter.toISOString(),
    fingerprint,
    certificatePem: pem,
    privateKeyPem: forge.pki.privateKeyToPem(privateKey),
  };
}

// ---------- XML da DPS (leiaute 1.02) e assinatura XMLDSig ----------

function xmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function tag(name, value) {
  if (value === null || value === undefined || value === "") return "";
  return "<" + name + ">" + xmlEscape(value) + "</" + name + ">";
}

function money(cents) {
  return (Number(cents) / 100).toFixed(2);
}

function percent(value) {
  return Number(value).toFixed(2);
}

// dhEmi não pode estar no futuro: usa 1 minuto atrás, fuso de Brasília.
export function dhEmi(now = new Date()) {
  const shifted = new Date(now.getTime() - 60_000 - 3 * 60 * 60 * 1000);
  return shifted.toISOString().replace(/\.\d{3}Z$/, "-03:00");
}

export function competenceDate(now = new Date()) {
  const shifted = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  return shifted.toISOString().slice(0, 10);
}

export function dpsId({ codigoMunicipio, cnpj, serie, numero }) {
  return (
    "DPS" +
    codigoMunicipio +
    "2" +
    digits(cnpj).padStart(14, "0") +
    String(serie).padStart(5, "0") +
    String(numero).padStart(15, "0")
  );
}

function addressXml(endereco) {
  if (!endereco) return "";
  const { municipio_ibge, cep, logradouro, numero, complemento, bairro } = endereco;
  if (!municipio_ibge || !cep || !logradouro || !numero || !bairro) return "";
  return (
    "<end><endNac>" +
    tag("cMun", municipio_ibge) +
    tag("CEP", digits(cep)) +
    "</endNac>" +
    tag("xLgr", logradouro) +
    tag("nro", numero) +
    tag("xCpl", complemento) +
    tag("xBairro", bairro) +
    "</end>"
  );
}

const OP_SIMP_NAC = { normal: "1", mei: "2", simples: "3" };

export function buildDpsXml({ config, tomador, descricao, valorCentavos, serie, numero, tpAmb, now = new Date(), infoComplementar = null }) {
  const id = dpsId({
    codigoMunicipio: config.codigo_municipio_ibge,
    cnpj: config.cnpj,
    serie,
    numero,
  });
  const regTrib =
    "<regTrib>" +
    tag("opSimpNac", OP_SIMP_NAC[config.regime] ?? "3") +
    (config.regime === "simples" ? tag("regApTribSN", config.reg_ap_trib_sn ?? "1") : "") +
    tag("regEspTrib", config.reg_esp_trib ?? "0") +
    "</regTrib>";
  const prest =
    "<prest>" +
    tag("CNPJ", digits(config.cnpj)) +
    tag("IM", config.inscricao_municipal) +
    tag("xNome", config.razao_social) +
    addressXml({
      municipio_ibge: config.codigo_municipio_ibge,
      cep: config.cep,
      logradouro: config.logradouro,
      numero: config.numero,
      complemento: config.complemento,
      bairro: config.bairro,
    }) +
    tag("fone", digits(config.telefone) || null) +
    tag("email", config.email) +
    regTrib +
    "</prest>";
  const documento = digits(tomador.documento);
  const toma =
    "<toma>" +
    (documento.length === 14 ? tag("CNPJ", documento) : tag("CPF", documento)) +
    tag("xNome", tomador.nome) +
    addressXml(tomador.endereco) +
    tag("email", tomador.email) +
    "</toma>";
  const serv =
    "<serv><locPrest>" +
    tag("cLocPrestacao", config.codigo_municipio_ibge) +
    "</locPrest><cServ>" +
    tag("cTribNac", config.codigo_servico || "140101") +
    tag("cTribMun", config.codigo_tributacao_municipal) +
    tag("xDescServ", String(descricao).slice(0, 2000)) +
    "</cServ>" +
    (infoComplementar
      ? "<infoCompl>" + tag("xInfComp", String(infoComplementar).slice(0, 2000)) + "</infoCompl>"
      : "") +
    "</serv>";
  const totTrib = config.aliquota_simples != null
    ? "<totTrib><pTotTribSN>" + percent(config.aliquota_simples) + "</pTotTribSN></totTrib>"
    : "<totTrib><indTotTrib>0</indTotTrib></totTrib>";
  const valores =
    "<valores><vServPrest>" +
    tag("vServ", money(valorCentavos)) +
    "</vServPrest><trib><tribMun>" +
    tag("tribISSQN", "1") +
    tag("tpRetISSQN", config.iss_retido ? "2" : "1") +
    (config.aliquota_iss != null ? tag("pAliq", percent(config.aliquota_iss)) : "") +
    "</tribMun>" +
    totTrib +
    "</trib></valores>";
  const ibsCbs = config.cst_ibs_cbs && config.c_class_trib && config.c_ind_op
    ? "<IBSCBS>" + tag("cIndOp", config.c_ind_op) +
      "<valores><trib>" + tag("CST", config.cst_ibs_cbs) + tag("cClassTrib", config.c_class_trib) +
      "</trib></valores></IBSCBS>"
    : "";
  const infDps =
    '<infDPS Id="' + id + '">' +
    tag("tpAmb", tpAmb) +
    tag("dhEmi", dhEmi(now)) +
    tag("verAplic", VER_APLIC) +
    tag("serie", String(serie)) +
    tag("nDPS", String(numero)) +
    tag("dCompet", competenceDate(now)) +
    tag("tpEmit", "1") +
    tag("finNFSe", "0") +
    tag("cLocEmi", config.codigo_municipio_ibge) +
    prest +
    toma +
    tag("indDest", "0") +
    serv +
    valores +
    ibsCbs +
    "</infDPS>";
  return { id, xml: '<DPS xmlns="' + NS + '" versao="' + VERSAO + '">' + infDps + "</DPS>", infDps };
}

export function buildCancelXml({ chaveAcesso, cnpjAutor, codigoMotivo, motivo, tpAmb, now = new Date() }) {
  const id = "PRE" + chaveAcesso + "101101";
  const infPedReg =
    '<infPedReg Id="' + id + '">' +
    tag("tpAmb", tpAmb) +
    tag("verAplic", VER_APLIC) +
    tag("dhEvento", dhEmi(now)) +
    tag("CNPJAutor", digits(cnpjAutor)) +
    tag("chNFSe", chaveAcesso) +
    "<e101101>" +
    tag("xDesc", "Cancelamento de NFS-e") +
    tag("cMotivo", codigoMotivo) +
    tag("xMotivo", motivo) +
    "</e101101></infPedReg>";
  return {
    id,
    xml: '<pedRegEvento xmlns="' + NS + '" versao="' + VERSAO + '">' + infPedReg + "</pedRegEvento>",
    infPedReg,
  };
}

// Assinatura enveloped XMLDSig: C14N inclusivo, SHA-256, RSA-SHA256.
// O XML é gerado deterministicamente (sem espaços entre elementos), então a
// forma canônica do elemento assinado é ele próprio com o namespace padrão
// herdado declarado — é assim que o verificador do Gov o reconstrói.
export function signXml(xml, signedElementXml, signedId, certificatePem, privateKeyPem) {
  const elementName = signedElementXml.match(/^<([A-Za-z]+)/)[1];
  const canonical = signedElementXml.replace(
    "<" + elementName + " ",
    "<" + elementName + ' xmlns="' + NS + '" ',
  );
  const digest = createHash("sha256").update(canonical, "utf8").digest("base64");
  const signedInfo =
    '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">' +
    '<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>' +
    '<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"/>' +
    '<Reference URI="#' + signedId + '">' +
    "<Transforms>" +
    '<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>' +
    '<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>' +
    "</Transforms>" +
    '<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"/>' +
    "<DigestValue>" + digest + "</DigestValue>" +
    "</Reference></SignedInfo>";
  const signer = createSign("RSA-SHA256");
  signer.update(signedInfo, "utf8");
  const signatureValue = signer.sign(privateKeyPem, "base64");
  const certBase64 = certificatePem
    .replace(/-----[^-]+-----/g, "")
    .replace(/\s/g, "");
  const signature =
    '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">' +
    signedInfo.replace(' xmlns="http://www.w3.org/2000/09/xmldsig#"', "") +
    "<SignatureValue>" + signatureValue + "</SignatureValue>" +
    "<KeyInfo><X509Data><X509Certificate>" + certBase64 + "</X509Certificate></X509Data></KeyInfo>" +
    "</Signature>";
  const closing = xml.lastIndexOf("</");
  return '<?xml version="1.0" encoding="UTF-8"?>' + xml.slice(0, closing) + signature + xml.slice(closing);
}

export function gzipBase64(text) {
  return gzipSync(Buffer.from(text, "utf8")).toString("base64");
}

export function gunzipBase64(value) {
  return gunzipSync(Buffer.from(value, "base64")).toString("utf8");
}

export function extractTag(xml, name) {
  const match = String(xml ?? "").match(
    new RegExp("<" + name + "(?:\\s[^>]*)?>([^<]*)</" + name + ">"),
  );
  return match ? match[1].trim() : null;
}

// ---------- DANFSe local (PDF simples a partir do XML autorizado) ----------

function pdfEscape(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x20-\x7E]/g, "?")
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function wrapText(text, width) {
  const words = String(text ?? "").split(/\s+/).filter(Boolean);
  const lines = [];
  let line = "";
  for (const word of words) {
    if ((line + " " + word).trim().length > width) {
      if (line) lines.push(line);
      line = word.slice(0, width);
    } else {
      line = (line + " " + word).trim();
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, 8);
}

export function generateDanfsePdf(xml, { cancelada = false } = {}) {
  const numero = extractTag(xml, "nNFSe") || "-";
  const chave = extractTag(xml, "chNFSe") || extractTag(xml, "chaveAcesso") || "-";
  const prestador = extractTag(xml, "xNome") || "-";
  const cnpj = extractTag(xml, "CNPJ") || "-";
  const descricao = extractTag(xml, "xDescServ") || "-";
  const valor = extractTag(xml, "vServ") || extractTag(xml, "vLiq") || "-";
  const competencia = extractTag(xml, "dCompet") || "-";
  const lines = [
    ["DANFSe - Documento Auxiliar da NFS-e", 16],
    [cancelada ? "NOTA CANCELADA" : "NFS-e autorizada", 12],
    ["Numero da NFS-e: " + numero, 11],
    ["Chave de acesso: " + chave, 9],
    ["Competencia: " + competencia, 11],
    ["Prestador: " + prestador, 11],
    ["CNPJ do prestador: " + cnpj, 11],
    ["Valor do servico (mao de obra): R$ " + String(valor).replace(".", ","), 11],
    ["Descricao do servico:", 11],
    ...wrapText(descricao, 92).map((line) => [line, 10]),
    ["Gerado localmente a partir do XML autorizado pela SEFIN Nacional.", 9],
  ];
  let content = "BT /F1 16 Tf 48 780 Td";
  let first = true;
  for (const [text, size] of lines) {
    content += (first ? "" : " 0 -22 Td") + " /F1 " + size + " Tf (" + pdfEscape(text) + ") Tj";
    first = false;
  }
  content += " ET";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    "<< /Length " + Buffer.byteLength(content) + " >>\nstream\n" + content + "\nendstream",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf));
    pdf += (index + 1) + " 0 obj\n" + body + "\nendobj\n";
  });
  const xref = Buffer.byteLength(pdf);
  pdf += "xref\n0 " + (objects.length + 1) + "\n0000000000 65535 f \n";
  for (const offset of offsets) {
    pdf += String(offset).padStart(10, "0") + " 00000 n \n";
  }
  pdf +=
    "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return Buffer.from(pdf, "binary");
}

// Só a mão de obra entra na NFS-e; peças são documento estadual (NF-e).
export function laborCents(items) {
  return (items ?? [])
    .filter((item) => item.tipo === "servico")
    .reduce((sum, item) => {
      const unit = item.valor_unitario_centavos != null
        ? Number(item.valor_unitario_centavos)
        : Math.round(Number(item.valor_unitario ?? 0) * 100);
      return sum + Math.round(Number(item.quantidade ?? 1) * unit);
    }, 0);
}

// ---------- transporte SEFIN (mTLS com o A1 da oficina) ----------

export function sefinRequest({ method, url, body, pfx, senha, timeoutMs = 30000 }) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const request = https.request(
      url,
      {
        method,
        agent: new https.Agent({ pfx, passphrase: senha, keepAlive: false }),
        headers: {
          "content-type": "application/json",
          accept: "application/json",
          ...(payload ? { "content-length": Buffer.byteLength(payload) } : {}),
        },
        timeout: timeoutMs,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let parsed = null;
          try {
            parsed = text ? JSON.parse(text) : null;
          } catch {
            parsed = null;
          }
          resolve({ status: response.statusCode, body: parsed, text });
        });
      },
    );
    request.on("timeout", () => request.destroy(new Error("timeout")));
    request.on("error", reject);
    if (payload) request.write(payload);
    request.end();
  });
}

function govErrorMessage(body) {
  const erros = body?.erros ?? body?.errors ?? [];
  if (Array.isArray(erros) && erros.length) {
    return erros
      .map((erro) => [erro.codigo ?? erro.code, erro.mensagem ?? erro.message].filter(Boolean).join(" - "))
      .join("; ")
      .slice(0, 500);
  }
  return String(body?.mensagem ?? body?.message ?? "A SEFIN recusou a solicitação.").slice(0, 500);
}

// ---------- acesso às tabelas fiscais ----------

async function listFiscal(tables, tableId, officeId, extra = []) {
  const result = await fiscalCall(() =>
    tables.listRows({
      databaseId: FISCAL_DB,
      tableId,
      queries: [Query.equal("oficina_id", officeId), ...extra, Query.limit(100)],
      total: false,
    }),
  );
  return result.rows;
}

export async function getConfig(tables, officeId) {
  const rows = await listFiscal(tables, FISCAL_TABLES.config, officeId);
  return rows[0] ?? null;
}

export async function audit(tables, profile, entry) {
  try {
    await tables.createRow({
      databaseId: FISCAL_DB,
      tableId: FISCAL_TABLES.eventos,
      rowId: ID.unique(),
      data: {
        oficina_id: profile.oficina.id,
        documento_id: entry.documento_id ?? null,
        ordem_servico_id: entry.ordem_servico_id ?? null,
        tipo: entry.tipo,
        ator_usuario_id: profile.user.id,
        resultado: entry.resultado,
        codigo: entry.codigo ?? null,
        mensagem: entry.mensagem ? String(entry.mensagem).slice(0, 500) : null,
        criado_em: new Date().toISOString(),
      },
    });
  } catch {
    // Auditoria nunca bloqueia a operação fiscal nem vaza detalhe.
  }
}

function sanitizeConfig(config) {
  if (!config) return null;
  const {
    cert_cifrado: _cifrado,
    cert_iv: _iv,
    cert_tag: _tag,
    ...rest
  } = config;
  return {
    ...rest,
    certificado: config.cert_cifrado
      ? {
          presente: true,
          cnpj: config.cert_cnpj,
          validade_fim: config.cert_validade_fim,
          enviado_em: config.cert_enviado_em,
        }
      : { presente: false },
  };
}

function sanitizeDocument(doc) {
  if (!doc) return null;
  const { xml_autorizado: _xml, pdf_base64: _pdf, dps_xml_assinado: _dps, ...rest } = doc;
  return {
    ...rest,
    tem_xml: Boolean(doc.xml_autorizado),
    tem_pdf: Boolean(doc.pdf_base64),
  };
}

function normalizeConfig(body, existing) {
  const cnpj = digits(body.cnpj ?? existing?.cnpj);
  if (!isValidCnpj(cnpj)) fail(422, "validation_error", "Informe um CNPJ válido da oficina.");
  const regime = String(body.regime ?? existing?.regime ?? "simples");
  if (!["mei", "simples", "normal"].includes(regime)) {
    fail(422, "validation_error", "Regime tributário inválido.");
  }
  const municipio = digits(body.codigo_municipio_ibge ?? existing?.codigo_municipio_ibge);
  if (!/^\d{7}$/.test(municipio)) {
    fail(422, "validation_error", "Informe o código IBGE do município (7 dígitos).");
  }
  const codigoServico = digits(body.codigo_servico ?? existing?.codigo_servico ?? "140101");
  if (!/^\d{6}$/.test(codigoServico)) {
    fail(422, "validation_error", "Código de serviço nacional inválido (6 dígitos).");
  }
  const serie = Number(body.serie_dps ?? existing?.serie_dps ?? 1);
  if (!Number.isInteger(serie) || serie < 1 || serie > 49999) {
    fail(422, "validation_error", "Série da DPS deve ficar entre 1 e 49999.");
  }
  const proximo = Number(body.proximo_numero_dps ?? existing?.proximo_numero_dps ?? 1);
  if (!Number.isInteger(proximo) || proximo < 1) {
    fail(422, "validation_error", "Próximo número da DPS inválido.");
  }
  const regAp = body.reg_ap_trib_sn ?? existing?.reg_ap_trib_sn ?? "1";
  if (!["1", "2", "3"].includes(String(regAp))) {
    fail(422, "validation_error", "Regime de apuração do Simples inválido.");
  }
  return {
    cnpj,
    razao_social: requiredText(body.razao_social ?? existing?.razao_social, "Razão social", 300),
    inscricao_municipal: optionalText(body.inscricao_municipal ?? existing?.inscricao_municipal, 15),
    regime,
    reg_ap_trib_sn: regime === "simples" ? String(regAp) : null,
    reg_esp_trib: String(body.reg_esp_trib ?? existing?.reg_esp_trib ?? "0"),
    codigo_municipio_ibge: municipio,
    uf: optionalText(body.uf ?? existing?.uf, 2),
    cep: digits(body.cep ?? existing?.cep) || null,
    logradouro: optionalText(body.logradouro ?? existing?.logradouro, 255),
    numero: optionalText(body.numero ?? existing?.numero, 60),
    complemento: optionalText(body.complemento ?? existing?.complemento, 156),
    bairro: optionalText(body.bairro ?? existing?.bairro, 60),
    email: optionalText(body.email ?? existing?.email, 80),
    telefone: digits(body.telefone ?? existing?.telefone) || null,
    codigo_servico: codigoServico,
    codigo_tributacao_municipal:
      digits(body.codigo_tributacao_municipal ?? existing?.codigo_tributacao_municipal) || null,
    aliquota_iss: optionalPercent(body.aliquota_iss ?? existing?.aliquota_iss, "Alíquota do ISS"),
    iss_retido: Boolean(body.iss_retido ?? existing?.iss_retido),
    aliquota_simples: optionalPercent(
      body.aliquota_simples ?? existing?.aliquota_simples,
      "Alíquota do Simples Nacional",
    ),
    serie_dps: serie,
    proximo_numero_dps: Math.max(proximo, existing?.proximo_numero_dps ?? 1),
    cst_ibs_cbs: optionalText(body.cst_ibs_cbs ?? existing?.cst_ibs_cbs, 3),
    c_class_trib: optionalText(body.c_class_trib ?? existing?.c_class_trib, 6),
    c_ind_op: optionalText(body.c_ind_op ?? existing?.c_ind_op, 6),
  };
}

export async function loadOrder(tables, officeId, orderId) {
  let order = null;
  try {
    order = await tables.getRow({ databaseId: FISCAL_DB, tableId: T_ORDENS, rowId: orderId });
  } catch (error) {
    if (Number(error?.code) !== 404 && error?.type !== "row_not_found") throw error;
  }
  if (!order || order.oficina_id !== officeId) {
    fail(404, "not_found", "Ordem de serviço não encontrada.");
  }
  const itemsResult = await tables.listRows({
    databaseId: FISCAL_DB,
    tableId: T_ITENS,
    queries: [Query.equal("oficina_id", officeId), Query.equal("os_id", orderId), Query.limit(500)],
    total: false,
  });
  return { order, items: itemsResult.rows };
}

async function documentsForOrder(tables, officeId, orderId, ambiente) {
  // Só filtra pelos campos do índice comum (oficina_id + ordem_servico_id);
  // ambiente e ordenação são resolvidos em memória para não depender de
  // índices que o schema fiscal não cria.
  const rows = await listFiscal(tables, FISCAL_TABLES.documentos, officeId, [
    Query.equal("ordem_servico_id", orderId),
  ]);
  return rows
    .filter((row) => row.ambiente === ambiente)
    .sort((a, b) => String(b.criado_em ?? "").localeCompare(String(a.criado_em ?? "")));
}

async function updateDocument(tables, docId, data) {
  return fiscalCall(() =>
    tables.updateRow({
      databaseId: FISCAL_DB,
      tableId: FISCAL_TABLES.documentos,
      rowId: docId,
      data: { ...data, atualizado_em: new Date().toISOString() },
    }),
  );
}

async function finalizeAuthorized(tables, profile, doc, chaveAcesso, xmlAutorizado) {
  const pdf = generateDanfsePdf(xmlAutorizado);
  const updated = await updateDocument(tables, doc.$id, {
    status: "autorizada",
    chave_acesso: chaveAcesso,
    numero_nfse: extractTag(xmlAutorizado, "nNFSe"),
    xml_autorizado: xmlAutorizado,
    pdf_base64: pdf.toString("base64"),
    autorizado_em: new Date().toISOString(),
    erro_codigo: null,
    erro_mensagem: null,
  });
  await audit(tables, profile, {
    documento_id: doc.$id,
    ordem_servico_id: doc.ordem_servico_id,
    tipo: "emissao",
    resultado: "autorizada",
    codigo: chaveAcesso,
  });
  return updated;
}

// ---------- rotas ----------

export function isKnownFiscalPath(method, path) {
  const parts = String(path ?? "/").split("?")[0].replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts[0] === "fiscal" && parts[1] === "config" && parts.length === 2) {
    return ["GET", "POST"].includes(method);
  }
  if (parts[0] === "fiscal" && parts[1] === "certificado" && parts.length === 2) {
    return ["POST", "DELETE"].includes(method);
  }
  if (parts[0] === "fiscal" && parts[1] === "documentos" && parts.length === 4) {
    return (parts[3] === "cancelar" && method === "POST") ||
      (parts[3] === "arquivo" && method === "GET");
  }
  if (parts[0] === "orders" && parts.length === 3 && parts[2] === "nfse") {
    return ["GET", "POST"].includes(method);
  }
  return false;
}

function requireActive(settings) {
  if (!settings.ativa) {
    fail(409, "nfse_disabled", "A emissão da nota da mão de obra ainda não foi liberada neste sistema.");
  }
}

async function emitNfse({ tables, profile, orderId, body, settings, transport, env, now }) {
  requireActive(settings);
  if (!profile.podeGravar) {
    fail(423, "subscription_read_only", "A assinatura está bloqueada ou o teste grátis venceu.");
  }
  const officeId = profile.oficina.id;
  const config = await getConfig(tables, officeId);
  if (!config) fail(409, "nfse_not_configured", "Preencha o cadastro fiscal da oficina antes de emitir.");
  if (!config.cert_cifrado) fail(409, "nfse_certificate_missing", "Envie o certificado A1 da oficina antes de emitir.");

  const { order, items } = await loadOrder(tables, officeId, orderId);
  if (order.status !== "entregue") {
    fail(409, "order_not_delivered", "A NFS-e só pode ser emitida de uma OS entregue.");
  }
  const valorCentavos = laborCents(items);
  if (valorCentavos <= 0) {
    fail(422, "no_labor_value", "Esta OS não tem mão de obra para emitir NFS-e (peças não entram na nota de serviço).");
  }
  const tomador = body.tomador ?? {};
  const documento = digits(tomador.documento);
  if (!(documento.length === 11 ? isValidCpf(documento) : isValidCnpj(documento))) {
    fail(422, "invalid_taker_document", "Informe um CPF ou CNPJ válido do cliente (tomador).");
  }
  const tomadorNome = requiredText(tomador.nome, "Nome do cliente (tomador)", 300);
  const endereco = tomador.endereco && typeof tomador.endereco === "object"
    ? {
        municipio_ibge: digits(tomador.endereco.municipio_ibge) || null,
        cep: digits(tomador.endereco.cep) || null,
        logradouro: optionalText(tomador.endereco.logradouro, 255),
        numero: optionalText(tomador.endereco.numero, 60),
        complemento: optionalText(tomador.endereco.complemento, 156),
        bairro: optionalText(tomador.endereco.bairro, 60),
      }
    : null;
  const descricao = optionalText(body.descricao, 2000) ||
    items
      .filter((item) => item.tipo === "servico")
      .map((item) => item.descricao)
      .filter(Boolean)
      .join("; ")
      .slice(0, 2000) ||
    "Serviços de manutenção em veículo";

  const existing = await documentsForOrder(tables, officeId, orderId, settings.ambiente);
  const active = existing.find((doc) => ["autorizada", "enviada"].includes(doc.status));
  const { pfx, senha } = decryptCertificate(config, officeId, env);
  const parsed = parseCertificate(pfx, senha, now);
  if (parsed.cnpjs.length && !parsed.cnpjs.includes(digits(config.cnpj))) {
    fail(409, "certificate_cnpj_mismatch", "O certificado não pertence ao CNPJ do cadastro fiscal.");
  }

  let doc = active ?? null;
  if (doc?.status === "autorizada") return { doc, reused: true };

  if (!doc) {
    const serie = config.serie_dps ?? 1;
    const numero = config.proximo_numero_dps ?? 1;
    const built = buildDpsXml({
      config,
      tomador: { documento, nome: tomadorNome, email: optionalText(tomador.email, 80), endereco },
      descricao,
      valorCentavos,
      serie,
      numero,
      tpAmb: settings.tpAmb,
      now,
      infoComplementar: order.numero ? "Ordem de serviço " + order.numero : null,
    });
    const signed = signXml(built.xml, built.infDps, built.id, parsed.certificatePem, parsed.privateKeyPem);
    const attempt = existing.length + 1;
    const docId = ID.unique();
    // Reserva o número da DPS e grava o documento ANTES de falar com o Gov:
    // se a resposta se perder, a retentativa consulta a mesma DPS em vez de
    // emitir outra nota.
    const tx = await fiscalCall(() => tables.createTransaction({ ttl: 60 }));
    try {
      await tables.createOperations({
        transactionId: tx.$id,
        operations: [
          {
            action: "update",
            databaseId: FISCAL_DB,
            tableId: FISCAL_TABLES.config,
            rowId: config.$id,
            data: { proximo_numero_dps: numero + 1, atualizado_em: new Date().toISOString() },
          },
          {
            action: "create",
            databaseId: FISCAL_DB,
            tableId: FISCAL_TABLES.documentos,
            rowId: docId,
            data: {
              oficina_id: officeId,
              ordem_servico_id: orderId,
              ambiente: settings.ambiente,
              status: "enviada",
              chave_idempotencia: officeId + ":" + orderId + ":" + settings.ambiente + ":" + attempt,
              dps_id: built.id,
              dps_serie: serie,
              dps_numero: numero,
              dps_xml_assinado: signed,
              valor_mao_de_obra_centavos: valorCentavos,
              tomador_documento: documento,
              tomador_nome: tomadorNome,
              descricao_servico: descricao,
              criado_em: new Date().toISOString(),
              atualizado_em: new Date().toISOString(),
            },
          },
        ],
      });
      await tables.updateTransaction({ transactionId: tx.$id, commit: true });
    } catch (error) {
      try {
        const current = await tables.getTransaction({ transactionId: tx.$id });
        if (current.status === "pending") {
          await tables.updateTransaction({ transactionId: tx.$id, rollback: true });
        }
      } catch {
        // Transação expirada é revertida pelo Appwrite.
      }
      if (isSchemaMissing(error)) schemaFail();
      if (Number(error?.code) === 409) {
        fail(409, "nfse_conflict", "Outra emissão está em andamento para esta OS. Tente novamente em instantes.");
      }
      throw error;
    }
    doc = await fiscalCall(() =>
      tables.getRow({ databaseId: FISCAL_DB, tableId: FISCAL_TABLES.documentos, rowId: docId }),
    );
    await audit(tables, profile, {
      documento_id: doc.$id,
      ordem_servico_id: orderId,
      tipo: "emissao",
      resultado: "enviada",
      codigo: built.id,
    });
  } else {
    // Retentativa de envio incerto: pergunta ao Gov se a DPS já existe.
    let check = null;
    try {
      check = await transport({
        method: "GET",
        url: settings.baseUrl + "/dps/" + encodeURIComponent(doc.dps_id),
        pfx,
        senha,
      });
    } catch {
      check = null;
    }
    if (check?.status === 200 && check.body?.chaveAcesso && check.body?.nfseXmlGZipB64) {
      const updated = await finalizeAuthorized(
        tables, profile, doc, check.body.chaveAcesso, gunzipBase64(check.body.nfseXmlGZipB64),
      );
      return { doc: updated, reused: true };
    }
    if (check && check.status !== 404) {
      fail(502, "nfse_uncertain", "Não foi possível confirmar se a nota já foi emitida. Tente novamente em instantes.");
    }
  }

  let response;
  try {
    response = await transport({
      method: "POST",
      url: settings.baseUrl + "/nfse",
      body: { dpsXmlGZipB64: gzipBase64(doc.dps_xml_assinado) },
      pfx,
      senha,
    });
  } catch {
    await audit(tables, profile, {
      documento_id: doc.$id, ordem_servico_id: orderId,
      tipo: "emissao", resultado: "erro_transporte",
    });
    fail(502, "nfse_uncertain", "A conexão com a SEFIN falhou. Tente emitir novamente: o sistema confere antes de duplicar a nota.");
  }

  if ((response.status === 201 || response.status === 200) && response.body?.chaveAcesso) {
    const xml = response.body.nfseXmlGZipB64
      ? gunzipBase64(response.body.nfseXmlGZipB64)
      : doc.dps_xml_assinado;
    const updated = await finalizeAuthorized(tables, profile, doc, response.body.chaveAcesso, xml);
    return { doc: updated, reused: false };
  }
  if (response.status >= 400 && response.status < 500) {
    const mensagem = govErrorMessage(response.body);
    await updateDocument(tables, doc.$id, {
      status: "rejeitada",
      erro_codigo: String(response.body?.erros?.[0]?.codigo ?? response.status),
      erro_mensagem: mensagem,
    });
    await audit(tables, profile, {
      documento_id: doc.$id, ordem_servico_id: orderId,
      tipo: "emissao", resultado: "rejeitada", mensagem,
    });
    fail(422, "nfse_rejected", "A SEFIN rejeitou a nota: " + mensagem);
  }
  fail(502, "nfse_uncertain", "A SEFIN não confirmou a emissão. Tente novamente: o sistema confere antes de duplicar a nota.");
}

async function cancelNfse({ tables, profile, documentId, body, settings, transport, env, now }) {
  requireActive(settings);
  const officeId = profile.oficina.id;
  let doc = null;
  try {
    doc = await fiscalCall(() =>
      tables.getRow({ databaseId: FISCAL_DB, tableId: FISCAL_TABLES.documentos, rowId: documentId }),
    );
  } catch (error) {
    if (error?.code === "nfse_schema_not_configured") throw error;
    if (Number(error?.code) !== 404 && error?.type !== "row_not_found") throw error;
  }
  if (!doc || doc.oficina_id !== officeId) fail(404, "not_found", "Nota fiscal não encontrada.");
  if (doc.status === "cancelada") return doc;
  if (doc.status !== "autorizada" || !doc.chave_acesso) {
    fail(409, "nfse_not_cancellable", "Só uma nota autorizada pode ser cancelada.");
  }
  const codigoMotivo = String(body.c_motivo ?? "9");
  if (!["1", "2", "9"].includes(codigoMotivo)) {
    fail(422, "validation_error", "Motivo de cancelamento inválido.");
  }
  const motivo = requiredText(body.x_motivo, "Justificativa do cancelamento", 255);
  if (motivo.length < 15) {
    fail(422, "validation_error", "A justificativa do cancelamento deve ter pelo menos 15 caracteres.");
  }
  const config = await getConfig(tables, officeId);
  if (!config?.cert_cifrado) fail(409, "nfse_certificate_missing", "Envie o certificado A1 da oficina antes de cancelar.");
  const { pfx, senha } = decryptCertificate(config, officeId, env);
  const parsed = parseCertificate(pfx, senha, now);
  const built = buildCancelXml({
    chaveAcesso: doc.chave_acesso,
    cnpjAutor: config.cnpj,
    codigoMotivo,
    motivo,
    tpAmb: settings.tpAmb,
    now,
  });
  const signed = signXml(built.xml, built.infPedReg, built.id, parsed.certificatePem, parsed.privateKeyPem);
  let response;
  try {
    response = await transport({
      method: "POST",
      url: settings.baseUrl + "/nfse/" + encodeURIComponent(doc.chave_acesso) + "/eventos",
      body: { pedidoRegistroEventoXmlGZipB64: gzipBase64(signed) },
      pfx,
      senha,
    });
  } catch {
    fail(502, "nfse_uncertain", "A conexão com a SEFIN falhou durante o cancelamento. Confira o status antes de repetir.");
  }
  if (response.status === 201 || response.status === 200) {
    const pdf = doc.xml_autorizado
      ? generateDanfsePdf(doc.xml_autorizado, { cancelada: true }).toString("base64")
      : doc.pdf_base64;
    const updated = await updateDocument(tables, doc.$id, {
      status: "cancelada",
      cancelado_em: new Date().toISOString(),
      cancelamento_motivo: motivo,
      pdf_base64: pdf,
    });
    await audit(tables, profile, {
      documento_id: doc.$id, ordem_servico_id: doc.ordem_servico_id,
      tipo: "cancelamento", resultado: "cancelada", mensagem: motivo,
    });
    return updated;
  }
  const mensagem = govErrorMessage(response.body);
  await audit(tables, profile, {
    documento_id: doc.$id, ordem_servico_id: doc.ordem_servico_id,
    tipo: "cancelamento", resultado: "rejeitado", mensagem,
  });
  fail(422, "nfse_cancel_rejected", "A SEFIN recusou o cancelamento: " + mensagem);
}

export async function handleFiscalRoute({
  req,
  res,
  tables,
  profile,
  json,
  transport = sefinRequest,
  env = process.env,
  now = new Date(),
}) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const body = parseBody(req);
  const settings = fiscalSettings(env);
  ownerCheck(profile);
  completePlanCheck(profile);
  const officeId = profile.oficina.id;

  if (method === "GET" && path === "/fiscal/config") {
    let config = null;
    let schemaPronto = true;
    try {
      config = await getConfig(tables, officeId);
    } catch (error) {
      if (error?.code !== "nfse_schema_not_configured") throw error;
      schemaPronto = false;
    }
    return json(res, req, {
      ok: true,
      data: {
        ativa: settings.ativa,
        ambiente: settings.ambiente,
        schema_pronto: schemaPronto,
        config: sanitizeConfig(config),
      },
    });
  }

  if (method === "POST" && path === "/fiscal/config") {
    const existing = await getConfig(tables, officeId);
    const data = normalizeConfig(body, existing);
    const saved = existing
      ? await fiscalCall(() =>
          tables.updateRow({
            databaseId: FISCAL_DB,
            tableId: FISCAL_TABLES.config,
            rowId: existing.$id,
            data: { ...data, atualizado_em: new Date().toISOString() },
          }),
        )
      : await fiscalCall(() =>
          tables.createRow({
            databaseId: FISCAL_DB,
            tableId: FISCAL_TABLES.config,
            rowId: ID.unique(),
            data: {
              oficina_id: officeId,
              ...data,
              criado_em: new Date().toISOString(),
              atualizado_em: new Date().toISOString(),
            },
          }),
        );
    await audit(tables, profile, { tipo: "configuracao", resultado: "salva" });
    return json(res, req, { ok: true, data: sanitizeConfig(saved) });
  }

  if (method === "POST" && path === "/fiscal/certificado") {
    requireActive(settings);
    const config = await getConfig(tables, officeId);
    if (!config) fail(409, "nfse_not_configured", "Preencha o cadastro fiscal antes de enviar o certificado.");
    const base64 = String(body.arquivo_base64 ?? "");
    const senha = String(body.senha ?? "");
    if (!base64 || !senha) fail(422, "validation_error", "Envie o arquivo do certificado e a senha.");
    const pfx = Buffer.from(base64, "base64");
    if (!pfx.length || pfx.length > MAX_CERT_BYTES) {
      fail(422, "invalid_certificate", "Arquivo de certificado inválido ou grande demais.");
    }
    const parsed = parseCertificate(pfx, senha, now);
    if (!parsed.cnpjs.includes(digits(config.cnpj))) {
      fail(422, "certificate_cnpj_mismatch", "O certificado não pertence ao CNPJ do cadastro fiscal.");
    }
    const encrypted = encryptCertificate({ pfx, senha }, officeId, env);
    const saved = await fiscalCall(() =>
      tables.updateRow({
        databaseId: FISCAL_DB,
        tableId: FISCAL_TABLES.config,
        rowId: config.$id,
        data: {
          ...encrypted,
          cert_cnpj: digits(config.cnpj),
          cert_validade_inicio: parsed.validadeInicio,
          cert_validade_fim: parsed.validadeFim,
          cert_fingerprint: parsed.fingerprint,
          cert_enviado_em: new Date().toISOString(),
          atualizado_em: new Date().toISOString(),
        },
      }),
    );
    await audit(tables, profile, { tipo: "certificado", resultado: "enviado" });
    return json(res, req, { ok: true, data: sanitizeConfig(saved) });
  }

  if (method === "DELETE" && path === "/fiscal/certificado") {
    const config = await getConfig(tables, officeId);
    if (config?.cert_cifrado) {
      await fiscalCall(() =>
        tables.updateRow({
          databaseId: FISCAL_DB,
          tableId: FISCAL_TABLES.config,
          rowId: config.$id,
          data: {
            cert_cifrado: null, cert_iv: null, cert_tag: null, cert_versao_chave: null,
            cert_cnpj: null, cert_validade_inicio: null, cert_validade_fim: null,
            cert_fingerprint: null, cert_enviado_em: null,
            atualizado_em: new Date().toISOString(),
          },
        }),
      );
      await audit(tables, profile, { tipo: "certificado", resultado: "removido" });
    }
    return json(res, req, { ok: true });
  }

  if (parts[0] === "orders" && parts[2] === "nfse" && method === "GET") {
    let order = null;
    let items = [];
    let docs = [];
    let config = null;
    let schemaPronto = true;
    try {
      ({ order, items } = await loadOrder(tables, officeId, parts[1]));
      docs = await documentsForOrder(tables, officeId, parts[1], settings.ambiente);
      config = await getConfig(tables, officeId);
    } catch (error) {
      // Qualquer consulta recusada neste caminho vira aviso claro de schema,
      // nunca 500 genérico na tela da OS.
      if (error?.code !== "nfse_schema_not_configured" && !isSchemaMissing(error)) throw error;
      schemaPronto = false;
    }
    return json(res, req, {
      ok: true,
      data: {
        ativa: settings.ativa,
        ambiente: settings.ambiente,
        schema_pronto: schemaPronto,
        entregue: order?.status === "entregue",
        valor_mao_de_obra_centavos: laborCents(items),
        cadastro_fiscal_pronto: Boolean(config),
        certificado_presente: Boolean(config?.cert_cifrado),
        documento: sanitizeDocument(docs[0] ?? null),
      },
    });
  }

  if (parts[0] === "orders" && parts[2] === "nfse" && method === "POST") {
    const { doc, reused } = await emitNfse({
      tables, profile, orderId: parts[1], body, settings, transport, env, now,
    });
    return json(res, req, { ok: true, data: sanitizeDocument(doc), reutilizada: reused });
  }

  if (parts[0] === "fiscal" && parts[1] === "documentos" && parts[3] === "cancelar" && method === "POST") {
    const doc = await cancelNfse({
      tables, profile, documentId: parts[2], body, settings, transport, env, now,
    });
    return json(res, req, { ok: true, data: sanitizeDocument(doc) });
  }

  if (parts[0] === "fiscal" && parts[1] === "documentos" && parts[3] === "arquivo" && method === "GET") {
    const tipo = String(req.query?.tipo ?? "xml");
    let doc = null;
    try {
      doc = await fiscalCall(() =>
        tables.getRow({ databaseId: FISCAL_DB, tableId: FISCAL_TABLES.documentos, rowId: parts[2] }),
      );
    } catch (error) {
      if (error?.code === "nfse_schema_not_configured") throw error;
      if (Number(error?.code) !== 404 && error?.type !== "row_not_found") throw error;
    }
    if (!doc || doc.oficina_id !== officeId) fail(404, "not_found", "Nota fiscal não encontrada.");
    if (tipo === "pdf") {
      if (!doc.pdf_base64) fail(404, "not_found", "PDF da nota ainda não disponível.");
      return json(res, req, {
        ok: true,
        data: {
          nome: "nfse-" + (doc.numero_nfse ?? doc.$id) + ".pdf",
          mime: "application/pdf",
          conteudo_base64: doc.pdf_base64,
        },
      });
    }
    if (!doc.xml_autorizado) fail(404, "not_found", "XML da nota ainda não disponível.");
    return json(res, req, {
      ok: true,
      data: {
        nome: "nfse-" + (doc.numero_nfse ?? doc.$id) + ".xml",
        mime: "application/xml",
        conteudo_base64: Buffer.from(doc.xml_autorizado, "utf8").toString("base64"),
      },
    });
  }

  return null;
}
