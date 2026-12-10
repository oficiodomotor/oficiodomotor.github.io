import { createHash, createSign, randomInt } from "node:crypto";
import https from "node:https";
import { ID, Query } from "node-appwrite";
import {
  FISCAL_DB as DB,
  audit,
  completePlanCheck,
  decryptCertificate,
  digits,
  extractTag,
  fail,
  fiscalCall,
  getConfig,
  isSchemaMissing,
  isValidCnpj,
  isValidCpf,
  loadOrder,
  optionalText,
  ownerCheck,
  parseBody,
  parseCertificate,
  requiredText,
} from "./fiscal.js";

// NF-e modelo 55 das peças da OS, direto no autorizador SEFAZ da UF, sem
// provedor pago. Desligada por padrão (NFE_ATIVA) e em homologação
// (NFE_AMBIENTE). Reaproveita cadastro fiscal e certificado A1 cifrado da
// NFS-e; configuração/documentos próprios ficam em om_config_nfe e
// om_documentos_nfe (schema em NFE.md, criado manualmente no Appwrite).

export const NFE_TABLES = Object.freeze({
  config: "om_config_nfe",
  documentos: "om_documentos_nfe",
});
const NS = "http://www.portalfiscal.inf.br/nfe";
const VER_PROC = "OficioMotor1.0";

export function nfeSettings(env = process.env) {
  const ativa = ["true", "1", "sim"].includes(
    String(env.NFE_ATIVA ?? "").trim().toLowerCase(),
  );
  const producao =
    String(env.NFE_AMBIENTE ?? "").trim().toLowerCase() === "producao";
  return {
    ativa,
    ambiente: producao ? "producao" : "homologacao",
    tpAmb: producao ? "1" : "2",
  };
}

// Autorizadores oficiais (Portal NF-e): SVRS atende 16 UFs, SVAN o MA e as
// demais têm SEFAZ própria. URLs 4.00 de homologação/produção por serviço.
const SVRS_UFS = ["AC", "AL", "AP", "CE", "DF", "ES", "PA", "PB", "PI", "RJ", "RN", "RO", "RR", "SC", "SE", "TO"];
function svrsUrls(host) {
  return {
    autorizacao: `https://${host}/ws/NfeAutorizacao/NFeAutorizacao4.asmx`,
    retAutorizacao: `https://${host}/ws/NfeRetAutorizacao/NFeRetAutorizacao4.asmx`,
    consulta: `https://${host}/ws/NfeConsulta/NfeConsulta4.asmx`,
    evento: `https://${host}/ws/recepcaoevento/recepcaoevento4.asmx`,
  };
}
function padraoUrls(base, { autorizacao = "NFeAutorizacao4", ret = "NFeRetAutorizacao4", consulta = "NFeConsultaProtocolo4", evento = "NFeRecepcaoEvento4" } = {}) {
  return {
    autorizacao: `${base}/${autorizacao}`,
    retAutorizacao: `${base}/${ret}`,
    consulta: `${base}/${consulta}`,
    evento: `${base}/${evento}`,
  };
}
const AUTORIZADORES = {
  SVRS: {
    homologacao: svrsUrls("nfe-homologacao.svrs.rs.gov.br"),
    producao: svrsUrls("nfe.svrs.rs.gov.br"),
  },
  SVAN: {
    homologacao: padraoUrls("https://hom.sefazvirtual.fazenda.gov.br", {
      autorizacao: "NFeAutorizacao4/NFeAutorizacao4.asmx",
      ret: "NFeRetAutorizacao4/NFeRetAutorizacao4.asmx",
      consulta: "NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx",
      evento: "NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
    }),
    producao: padraoUrls("https://www.sefazvirtual.fazenda.gov.br", {
      autorizacao: "NFeAutorizacao4/NFeAutorizacao4.asmx",
      ret: "NFeRetAutorizacao4/NFeRetAutorizacao4.asmx",
      consulta: "NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx",
      evento: "NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx",
    }),
  },
  AM: {
    homologacao: padraoUrls("https://homnfe.sefaz.am.gov.br/services2/services", { autorizacao: "NfeAutorizacao4", ret: "NfeRetAutorizacao4", consulta: "NfeConsulta4", evento: "RecepcaoEvento4" }),
    producao: padraoUrls("https://nfe.sefaz.am.gov.br/services2/services", { autorizacao: "NfeAutorizacao4", ret: "NfeRetAutorizacao4", consulta: "NfeConsulta4", evento: "RecepcaoEvento4" }),
  },
  BA: {
    homologacao: padraoUrls("https://hnfe.sefaz.ba.gov.br/webservices", { autorizacao: "NFeAutorizacao4/NFeAutorizacao4.asmx", ret: "NFeRetAutorizacao4/NFeRetAutorizacao4.asmx", consulta: "NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx", evento: "NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx" }),
    producao: padraoUrls("https://nfe.sefaz.ba.gov.br/webservices", { autorizacao: "NFeAutorizacao4/NFeAutorizacao4.asmx", ret: "NFeRetAutorizacao4/NFeRetAutorizacao4.asmx", consulta: "NFeConsultaProtocolo4/NFeConsultaProtocolo4.asmx", evento: "NFeRecepcaoEvento4/NFeRecepcaoEvento4.asmx" }),
  },
  GO: {
    homologacao: padraoUrls("https://homolog.sefaz.go.gov.br/nfe/services"),
    producao: padraoUrls("https://nfe.sefaz.go.gov.br/nfe/services"),
  },
  MG: {
    homologacao: padraoUrls("https://hnfe.fazenda.mg.gov.br/nfe2/services"),
    producao: padraoUrls("https://nfe.fazenda.mg.gov.br/nfe2/services"),
  },
  MS: {
    homologacao: padraoUrls("https://hom.nfe.sefaz.ms.gov.br/ws"),
    producao: padraoUrls("https://nfe.sefaz.ms.gov.br/ws"),
  },
  MT: {
    homologacao: padraoUrls("https://homologacao.sefaz.mt.gov.br/nfews/v2/services", { autorizacao: "NfeAutorizacao4", ret: "NfeRetAutorizacao4", consulta: "NfeConsulta4", evento: "RecepcaoEvento4" }),
    producao: padraoUrls("https://nfe.sefaz.mt.gov.br/nfews/v2/services", { autorizacao: "NfeAutorizacao4", ret: "NfeRetAutorizacao4", consulta: "NfeConsulta4", evento: "RecepcaoEvento4" }),
  },
  PE: {
    homologacao: padraoUrls("https://nfehomolog.sefaz.pe.gov.br/nfe-service/services"),
    producao: padraoUrls("https://nfe.sefaz.pe.gov.br/nfe-service/services"),
  },
  PR: {
    homologacao: padraoUrls("https://homologacao.nfe.sefa.pr.gov.br/nfe"),
    producao: padraoUrls("https://nfe.sefa.pr.gov.br/nfe"),
  },
  RS: {
    homologacao: svrsUrls("nfe-homologacao.sefazrs.rs.gov.br"),
    producao: svrsUrls("nfe.sefazrs.rs.gov.br"),
  },
  SP: {
    homologacao: padraoUrls("https://homologacao.nfe.fazenda.sp.gov.br/ws", { autorizacao: "nfeautorizacao4.asmx", ret: "nferetautorizacao4.asmx", consulta: "nfeconsultaprotocolo4.asmx", evento: "nferecepcaoevento4.asmx" }),
    producao: padraoUrls("https://nfe.fazenda.sp.gov.br/ws", { autorizacao: "nfeautorizacao4.asmx", ret: "nferetautorizacao4.asmx", consulta: "nfeconsultaprotocolo4.asmx", evento: "nferecepcaoevento4.asmx" }),
  },
};

export const UF_CODIGO = Object.freeze({
  RO: "11", AC: "12", AM: "13", RR: "14", PA: "15", AP: "16", TO: "17",
  MA: "21", PI: "22", CE: "23", RN: "24", PB: "25", PE: "26", AL: "27",
  SE: "28", BA: "29", MG: "31", ES: "32", RJ: "33", SP: "35", PR: "41",
  SC: "42", RS: "43", MS: "50", MT: "51", GO: "52", DF: "53",
});

export function autorizadorDaUf(uf, ambiente) {
  const sigla = String(uf ?? "").trim().toUpperCase();
  const nome = SVRS_UFS.includes(sigla) ? "SVRS" : sigla === "MA" ? "SVAN" : sigla;
  const urls = AUTORIZADORES[nome]?.[ambiente];
  if (!urls) return null;
  return { nome, urls };
}

export function ufsSuportadas() {
  return Object.keys(UF_CODIGO).filter((uf) => autorizadorDaUf(uf, "homologacao"));
}

function schemaFailNfe() {
  fail(
    503,
    "nfe_schema_not_configured",
    "As tabelas da NF-e no Appwrite (om_config_nfe e om_documentos_nfe) não estão acessíveis ou estão incompletas. Confira a criação das tabelas e índices (NFE.md).",
  );
}

async function nfeCall(operation) {
  try {
    return await fiscalCall(operation);
  } catch (error) {
    if (error?.code === "nfse_schema_not_configured" || isSchemaMissing(error)) schemaFailNfe();
    throw error;
  }
}

function requireActive(settings) {
  if (!settings.ativa) {
    fail(409, "nfe_disabled", "A emissão de NF-e está desligada (NFE_ATIVA).");
  }
}

// ---------- XML, chave de acesso e assinatura (SHA-1, padrão NF-e) ----------

function xmlEscape(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function tag(name, value) {
  if (value === null || value === undefined || value === "") return "";
  return "<" + name + ">" + xmlEscape(value) + "</" + name + ">";
}
function money(cents) {
  return (Number(cents) / 100).toFixed(2);
}
function decimal(value, places) {
  return Number(value).toFixed(places);
}

export function chaveAcessoNfe({ uf, cnpj, serie, numero, codigoNumerico, now = new Date() }) {
  const shifted = new Date(now.getTime() - 3 * 60 * 60 * 1000);
  const aamm =
    String(shifted.getUTCFullYear()).slice(2) +
    String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const base =
    UF_CODIGO[uf] + aamm + digits(cnpj).padStart(14, "0") + "55" +
    String(serie).padStart(3, "0") + String(numero).padStart(9, "0") +
    "1" + String(codigoNumerico).padStart(8, "0");
  let sum = 0;
  let weight = 2;
  for (let i = base.length - 1; i >= 0; i -= 1) {
    sum += Number(base[i]) * weight;
    weight = weight === 9 ? 2 : weight + 1;
  }
  const rest = sum % 11;
  return base + String(rest === 0 || rest === 1 ? 0 : 11 - rest);
}

function dhEmiNfe(now) {
  const shifted = new Date(now.getTime() - 60_000 - 3 * 60 * 60 * 1000);
  return shifted.toISOString().replace(/\.\d{3}Z$/, "-03:00");
}

export function partsCents(items) {
  return (items ?? [])
    .filter((item) => item.tipo === "peca")
    .reduce((sum, item) => {
      const unit = item.valor_unitario_centavos != null
        ? Number(item.valor_unitario_centavos)
        : Math.round(Number(item.valor_unitario ?? 0) * 100);
      return sum + Math.round(Number(item.quantidade ?? 1) * unit);
    }, 0);
}

function enderecoXml(grupo, endereco, uf) {
  return (
    "<" + grupo + ">" +
    tag("xLgr", endereco.logradouro) +
    tag("nro", endereco.numero) +
    tag("xCpl", endereco.complemento) +
    tag("xBairro", endereco.bairro) +
    tag("cMun", endereco.municipio_ibge) +
    tag("xMun", endereco.municipio_nome || "Municipio") +
    tag("UF", uf) +
    tag("CEP", digits(endereco.cep)) +
    tag("cPais", "1058") +
    tag("xPais", "Brasil") +
    tag("fone", digits(endereco.telefone) || null) +
    "</" + grupo + ">"
  );
}

function impostoXml(item, config) {
  const origem = item.origem ?? config.origem_padrao ?? "0";
  let icms;
  if (config.crt === "3") {
    const cst = item.cst_icms ?? config.cst_icms_padrao ?? "00";
    const aliquota = Number(item.aliquota_icms ?? config.aliquota_icms_padrao ?? 0);
    const valorIcms = Math.round(item.valorCentavos * aliquota) / 100;
    icms =
      "<ICMS><ICMS" + cst + ">" + tag("orig", origem) + tag("CST", cst) +
      tag("modBC", "3") + tag("vBC", money(item.valorCentavos)) +
      tag("pICMS", decimal(aliquota, 2)) + tag("vICMS", money(valorIcms)) +
      "</ICMS" + cst + "></ICMS>";
  } else {
    const csosn = item.csosn ?? config.csosn_padrao ?? "102";
    icms =
      "<ICMS><ICMSSN" + csosn + ">" + tag("orig", origem) + tag("CSOSN", csosn) +
      "</ICMSSN" + csosn + "></ICMS>";
  }
  const pisCst = config.crt === "3" ? "01" : "49";
  const pisAliq = config.crt === "3" ? Number(config.aliquota_pis_padrao ?? 0) : 0;
  const cofinsAliq = config.crt === "3" ? Number(config.aliquota_cofins_padrao ?? 0) : 0;
  const pis =
    "<PIS><PISAliq>" + tag("CST", pisCst) + tag("vBC", money(item.valorCentavos)) +
    tag("pPIS", decimal(pisAliq, 2)) +
    tag("vPIS", money(Math.round(item.valorCentavos * pisAliq) / 100)) + "</PISAliq></PIS>";
  const cofins =
    "<COFINS><COFINSAliq>" + tag("CST", pisCst) + tag("vBC", money(item.valorCentavos)) +
    tag("pCOFINS", decimal(cofinsAliq, 2)) +
    tag("vCOFINS", money(Math.round(item.valorCentavos * cofinsAliq) / 100)) + "</COFINSAliq></COFINS>";
  return "<imposto>" + icms + pis + cofins + "</imposto>";
}

export function buildNfeXml({ configFiscal, config, destinatario, itens, serie, numero, codigoNumerico, tpAmb, now = new Date(), infoComplementar = null }) {
  const uf = config.uf;
  const chave = chaveAcessoNfe({ uf, cnpj: configFiscal.cnpj, serie, numero, codigoNumerico, now });
  const totalCentavos = itens.reduce((sum, item) => sum + item.valorCentavos, 0);
  const idDest = destinatario.uf && destinatario.uf !== uf ? "2" : "1";
  const ide =
    "<ide>" + tag("cUF", UF_CODIGO[uf]) + tag("cNF", String(codigoNumerico).padStart(8, "0")) +
    tag("natOp", "VENDA DE PECAS") + tag("mod", "55") + tag("serie", String(serie)) +
    tag("nNF", String(numero)) + tag("dhEmi", dhEmiNfe(now)) + tag("tpNF", "1") +
    tag("idDest", idDest) + tag("cMunFG", configFiscal.codigo_municipio_ibge) +
    tag("tpImp", "1") + tag("tpEmis", "1") + tag("cDV", chave.slice(-1)) +
    tag("tpAmb", tpAmb) + tag("finNFe", "1") + tag("indFinal", "1") +
    tag("indPres", "1") + tag("procEmi", "0") + tag("verProc", VER_PROC) + "</ide>";
  const emit =
    "<emit>" + tag("CNPJ", digits(configFiscal.cnpj)) + tag("xNome", configFiscal.razao_social) +
    enderecoXml("enderEmit", {
      logradouro: configFiscal.logradouro, numero: configFiscal.numero,
      complemento: configFiscal.complemento, bairro: configFiscal.bairro,
      municipio_ibge: configFiscal.codigo_municipio_ibge,
      municipio_nome: config.municipio_nome, cep: configFiscal.cep,
      telefone: configFiscal.telefone,
    }, uf) +
    tag("IE", digits(config.inscricao_estadual)) + tag("CRT", config.crt) + "</emit>";
  const documento = digits(destinatario.documento);
  const nomeDest = tpAmb === "2"
    ? "NF-E EMITIDA EM AMBIENTE DE HOMOLOGACAO - SEM VALOR FISCAL"
    : destinatario.nome;
  const dest =
    "<dest>" +
    (documento.length === 14 ? tag("CNPJ", documento) : tag("CPF", documento)) +
    tag("xNome", nomeDest) +
    enderecoXml("enderDest", destinatario.endereco, destinatario.uf || uf) +
    tag("indIEDest", destinatario.inscricao_estadual ? "1" : "9") +
    tag("IE", digits(destinatario.inscricao_estadual) || null) +
    tag("email", destinatario.email) + "</dest>";
  const dets = itens.map((item, index) => {
    const quantidade = Number(item.quantidade ?? 1);
    const unitCentavos = Math.round(item.valorCentavos / quantidade);
    const prod =
      "<prod>" + tag("cProd", item.codigo || String(index + 1)) +
      tag("cEAN", "SEM GTIN") + tag("xProd", String(item.descricao).slice(0, 120)) +
      tag("NCM", digits(item.ncm)) + tag("CFOP", digits(item.cfop)) +
      tag("uCom", item.unidade || "UN") + tag("qCom", decimal(quantidade, 4)) +
      tag("vUnCom", decimal(unitCentavos / 100, 10)) + tag("vProd", money(item.valorCentavos)) +
      tag("cEANTrib", "SEM GTIN") + tag("uTrib", item.unidade || "UN") +
      tag("qTrib", decimal(quantidade, 4)) + tag("vUnTrib", decimal(unitCentavos / 100, 10)) +
      tag("indTot", "1") + "</prod>";
    return '<det nItem="' + (index + 1) + '">' + prod + impostoXml(item, config) + "</det>";
  }).join("");
  const icmsTotal = config.crt === "3"
    ? itens.reduce((sum, item) => sum + Math.round(item.valorCentavos * Number(item.aliquota_icms ?? config.aliquota_icms_padrao ?? 0)) / 100, 0)
    : 0;
  const total =
    "<total><ICMSTot>" + tag("vBC", money(config.crt === "3" ? totalCentavos : 0)) +
    tag("vICMS", money(icmsTotal)) + tag("vICMSDeson", "0.00") + tag("vFCP", "0.00") +
    tag("vBCST", "0.00") + tag("vST", "0.00") + tag("vFCPST", "0.00") +
    tag("vFCPSTRet", "0.00") + tag("vProd", money(totalCentavos)) + tag("vFrete", "0.00") +
    tag("vSeg", "0.00") + tag("vDesc", "0.00") + tag("vII", "0.00") + tag("vIPI", "0.00") +
    tag("vIPIDevol", "0.00") + tag("vPIS", "0.00") + tag("vCOFINS", "0.00") +
    tag("vOutro", "0.00") + tag("vNF", money(totalCentavos)) + "</ICMSTot></total>";
  const infNFe =
    '<infNFe Id="NFe' + chave + '" versao="4.00">' + ide + emit + dest + dets + total +
    "<transp>" + tag("modFrete", "9") + "</transp>" +
    "<pag><detPag>" + tag("tPag", "01") + tag("vPag", money(totalCentavos)) + "</detPag></pag>" +
    (infoComplementar ? "<infAdic>" + tag("infCpl", String(infoComplementar).slice(0, 2000)) + "</infAdic>" : "") +
    "</infNFe>";
  return {
    chave,
    infNFe,
    totalCentavos,
    xml: '<NFe xmlns="' + NS + '">' + infNFe + "</NFe>",
  };
}

export function buildCancelEventoXml({ chave, cnpj, protocolo, justificativa, tpAmb, uf, now = new Date() }) {
  const id = "ID110111" + chave + "01";
  const infEvento =
    '<infEvento Id="' + id + '">' + tag("cOrgao", UF_CODIGO[uf]) + tag("tpAmb", tpAmb) +
    tag("CNPJ", digits(cnpj)) + tag("chNFe", chave) + tag("dhEvento", dhEmiNfe(now)) +
    tag("tpEvento", "110111") + tag("nSeqEvento", "1") + tag("verEvento", "1.00") +
    "<detEvento versao=\"1.00\">" + tag("descEvento", "Cancelamento") +
    tag("nProt", protocolo) + tag("xJust", justificativa) + "</detEvento></infEvento>";
  return {
    id,
    infEvento,
    xml: '<evento xmlns="' + NS + '" versao="1.00">' + infEvento + "</evento>",
  };
}

// Assinatura enveloped XMLDSig da NF-e: C14N inclusivo, SHA-1, RSA-SHA1.
export function signNfeXml(xml, signedElementXml, signedId, certificatePem, privateKeyPem) {
  const elementName = signedElementXml.match(/^<([A-Za-z]+)/)[1];
  const canonical = signedElementXml.replace(
    "<" + elementName + " ",
    "<" + elementName + ' xmlns="' + NS + '" ',
  );
  const digest = createHash("sha1").update(canonical, "utf8").digest("base64");
  const signedInfo =
    '<SignedInfo xmlns="http://www.w3.org/2000/09/xmldsig#">' +
    '<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>' +
    '<SignatureMethod Algorithm="http://www.w3.org/2000/09/xmldsig#rsa-sha1"/>' +
    '<Reference URI="#' + signedId + '"><Transforms>' +
    '<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"/>' +
    '<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"/>' +
    "</Transforms>" +
    '<DigestMethod Algorithm="http://www.w3.org/2000/09/xmldsig#sha1"/>' +
    "<DigestValue>" + digest + "</DigestValue></Reference></SignedInfo>";
  const signer = createSign("RSA-SHA1");
  signer.update(signedInfo, "utf8");
  const signatureValue = signer.sign(privateKeyPem, "base64");
  const certBase64 = certificatePem.replace(/-----[^-]+-----/g, "").replace(/\s/g, "");
  const signature =
    '<Signature xmlns="http://www.w3.org/2000/09/xmldsig#">' +
    signedInfo.replace(' xmlns="http://www.w3.org/2000/09/xmldsig#"', "") +
    "<SignatureValue>" + signatureValue + "</SignatureValue>" +
    "<KeyInfo><X509Data><X509Certificate>" + certBase64 + "</X509Certificate></X509Data></KeyInfo>" +
    "</Signature>";
  const closing = xml.lastIndexOf("</");
  return xml.slice(0, closing) + signature + xml.slice(closing);
}

// ---------- SOAP SEFAZ (mTLS com o A1 da oficina) ----------

const SOAP_ACTIONS = {
  autorizacao: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeAutorizacao4/nfeAutorizacaoLote",
  retAutorizacao: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeRetAutorizacao4/nfeRetAutorizacaoLote",
  consulta: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeConsultaProtocolo4/nfeConsultaNF",
  evento: "http://www.portalfiscal.inf.br/nfe/wsdl/NFeRecepcaoEvento4/nfeRecepcaoEvento",
};

export function soapEnvelope(servico, dadosXml) {
  const metodo = {
    autorizacao: "nfeAutorizacaoLote",
    retAutorizacao: "nfeRetAutorizacaoLote",
    consulta: "nfeConsultaNF",
    evento: "nfeRecepcaoEvento",
  }[servico];
  const wsdl = {
    autorizacao: "NFeAutorizacao4",
    retAutorizacao: "NFeRetAutorizacao4",
    consulta: "NFeConsultaProtocolo4",
    evento: "NFeRecepcaoEvento4",
  }[servico];
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<soap12:Envelope xmlns:soap12="http://www.w3.org/2003/05/soap-envelope">' +
    "<soap12:Body>" +
    "<nfeDadosMsg xmlns=\"http://www.portalfiscal.inf.br/nfe/wsdl/" + wsdl + "\">" +
    dadosXml +
    "</nfeDadosMsg></soap12:Body></soap12:Envelope>"
  );
}

export function sefazRequest({ url, servico, dadosXml, pfx, senha, timeoutMs = 30000 }) {
  return new Promise((resolve, reject) => {
    const payload = soapEnvelope(servico, dadosXml);
    const request = https.request(
      url,
      {
        method: "POST",
        agent: new https.Agent({ pfx, passphrase: senha, keepAlive: false }),
        headers: {
          "content-type":
            'application/soap+xml; charset=utf-8; action="' + SOAP_ACTIONS[servico] + '"',
          "content-length": Buffer.byteLength(payload),
        },
        timeout: timeoutMs,
      },
      (response) => {
        const chunks = [];
        response.on("data", (chunk) => chunks.push(chunk));
        response.on("end", () =>
          resolve({ status: response.statusCode, text: Buffer.concat(chunks).toString("utf8") }),
        );
      },
    );
    request.on("timeout", () => request.destroy(new Error("timeout")));
    request.on("error", reject);
    request.write(payload);
    request.end();
  });
}

export function parseRetornoSefaz(text) {
  const xml = String(text ?? "");
  const protMatch = xml.match(/<protNFe[\s\S]*?<\/protNFe>/);
  const eventoMatch = xml.match(/<retEvento[\s\S]*?<\/retEvento>/);
  return {
    cStat: extractTag(xml, "cStat"),
    xMotivo: extractTag(xml, "xMotivo"),
    nRec: extractTag(xml, "nRec"),
    protocolo: protMatch ? extractTag(protMatch[0], "nProt") : null,
    protCStat: protMatch ? extractTag(protMatch[0], "cStat") : null,
    protXMotivo: protMatch ? extractTag(protMatch[0], "xMotivo") : null,
    protXml: protMatch ? protMatch[0] : null,
    eventoCStat: eventoMatch ? extractTag(eventoMatch[0], "cStat") : null,
    eventoXMotivo: eventoMatch ? extractTag(eventoMatch[0], "xMotivo") : null,
    eventoProtocolo: eventoMatch ? extractTag(eventoMatch[0], "nProt") : null,
  };
}

// ---------- DANFE local (PDF simples a partir do XML autorizado) ----------

function pdfEscape(text) {
  return String(text ?? "")
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E]/g, "?")
    .replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

export function generateDanfePdf(xml, { cancelada = false } = {}) {
  const chave = (String(xml).match(/Id="NFe(\d{44})"/) || [])[1] || "-";
  const numero = extractTag(xml, "nNF") || "-";
  const emitente = extractTag(xml, "xNome") || "-";
  const valor = extractTag(xml, "vNF") || "-";
  const protocolo = extractTag(xml, "nProt") || "-";
  const produtos = [...String(xml).matchAll(/<xProd>([^<]*)<\/xProd>/g)].map((m) => m[1]);
  const lines = [
    ["DANFE - Documento Auxiliar da NF-e (modelo 55)", 15],
    [cancelada ? "NOTA CANCELADA" : "NF-e autorizada", 12],
    ["Numero: " + numero, 11],
    ["Chave de acesso: " + chave, 9],
    ["Protocolo de autorizacao: " + protocolo, 10],
    ["Emitente: " + emitente, 11],
    ["Valor total das pecas: R$ " + String(valor).replace(".", ","), 11],
    ["Pecas:", 11],
    ...produtos.slice(0, 12).map((nome) => ["- " + nome, 10]),
    ["Gerado localmente a partir do XML autorizado pela SEFAZ.", 9],
  ];
  let content = "BT /F1 15 Tf 48 780 Td";
  let first = true;
  for (const [text, size] of lines) {
    content += (first ? "" : " 0 -22 Td") + " /F1 " + size + " Tf (" + pdfEscape(text.slice(0, 110)) + ") Tj";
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
  for (const offset of offsets) pdf += String(offset).padStart(10, "0") + " 00000 n \n";
  pdf += "trailer\n<< /Size " + (objects.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF";
  return Buffer.from(pdf, "binary");
}

// ---------- configuração e documentos ----------

async function listNfe(tables, tableId, officeId, extra = []) {
  const result = await nfeCall(() =>
    tables.listRows({
      databaseId: DB,
      tableId,
      queries: [Query.equal("oficina_id", officeId), ...extra, Query.limit(100)],
      total: false,
    }),
  );
  return result.rows;
}

async function getNfeConfig(tables, officeId) {
  const rows = await listNfe(tables, NFE_TABLES.config, officeId);
  return rows[0] ?? null;
}

async function documentsForOrder(tables, officeId, orderId, ambiente) {
  const rows = await listNfe(tables, NFE_TABLES.documentos, officeId, [
    Query.equal("ordem_servico_id", orderId),
  ]);
  return rows
    .filter((row) => row.ambiente === ambiente)
    .sort((a, b) => String(b.criado_em ?? "").localeCompare(String(a.criado_em ?? "")));
}

async function updateDocument(tables, docId, data) {
  return nfeCall(() =>
    tables.updateRow({
      databaseId: DB,
      tableId: NFE_TABLES.documentos,
      rowId: docId,
      data: { ...data, atualizado_em: new Date().toISOString() },
    }),
  );
}

function sanitizeDocument(doc) {
  if (!doc) return null;
  const { xml_autorizado: _xml, pdf_base64: _pdf, xml_assinado: _assinado, ...rest } = doc;
  return { ...rest, tem_xml: Boolean(doc.xml_autorizado), tem_pdf: Boolean(doc.pdf_base64) };
}

function optionalAliquota(value, label) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(String(value).replace(",", "."));
  if (!Number.isFinite(number) || number < 0 || number > 100) {
    fail(422, "validation_error", label + " inválida.");
  }
  return Math.round(number * 100) / 100;
}

function normalizeNfeConfig(body, existing, configFiscal) {
  const uf = String(body.uf ?? existing?.uf ?? configFiscal?.uf ?? "").trim().toUpperCase();
  if (!UF_CODIGO[uf]) fail(422, "validation_error", "Informe a UF da oficina.");
  const ie = digits(body.inscricao_estadual ?? existing?.inscricao_estadual);
  if (!ie || ie.length < 2 || ie.length > 14) {
    fail(422, "validation_error", "Informe a inscrição estadual da oficina.");
  }
  const crt = String(body.crt ?? existing?.crt ?? (configFiscal?.regime === "normal" ? "3" : configFiscal?.regime === "mei" ? "2" : "1"));
  if (!["1", "2", "3"].includes(crt)) fail(422, "validation_error", "CRT inválido (1 Simples, 2 MEI, 3 regime normal).");
  const serie = Number(body.serie_nfe ?? existing?.serie_nfe ?? 1);
  if (!Number.isInteger(serie) || serie < 1 || serie > 999) {
    fail(422, "validation_error", "Série da NF-e deve ficar entre 1 e 999.");
  }
  const proximo = Number(body.proximo_numero_nfe ?? existing?.proximo_numero_nfe ?? 1);
  if (!Number.isInteger(proximo) || proximo < 1 || proximo > 999999999) {
    fail(422, "validation_error", "Próximo número da NF-e inválido.");
  }
  const ncm = digits(body.ncm_padrao ?? existing?.ncm_padrao);
  if (ncm && !/^\d{8}$/.test(ncm)) fail(422, "validation_error", "NCM padrão deve ter 8 dígitos.");
  const cfop = digits(body.cfop_padrao ?? existing?.cfop_padrao ?? "5102");
  if (!/^\d{4}$/.test(cfop)) fail(422, "validation_error", "CFOP padrão deve ter 4 dígitos.");
  const csosn = digits(body.csosn_padrao ?? existing?.csosn_padrao ?? "102");
  if (crt !== "3" && !/^\d{3}$/.test(csosn)) fail(422, "validation_error", "CSOSN padrão deve ter 3 dígitos.");
  const cst = digits(body.cst_icms_padrao ?? existing?.cst_icms_padrao ?? "00");
  if (crt === "3" && !/^\d{2}$/.test(cst)) fail(422, "validation_error", "CST do ICMS padrão deve ter 2 dígitos.");
  const origem = String(body.origem_padrao ?? existing?.origem_padrao ?? "0");
  if (!/^[0-8]$/.test(origem)) fail(422, "validation_error", "Origem da mercadoria inválida (0 a 8).");
  return {
    uf,
    inscricao_estadual: ie,
    crt,
    municipio_nome: optionalText(body.municipio_nome ?? existing?.municipio_nome, 60),
    serie_nfe: serie,
    proximo_numero_nfe: Math.max(proximo, existing?.proximo_numero_nfe ?? 1),
    ncm_padrao: ncm || null,
    cfop_padrao: cfop,
    csosn_padrao: crt === "3" ? null : csosn,
    cst_icms_padrao: crt === "3" ? cst : null,
    origem_padrao: origem,
    unidade_padrao: optionalText(body.unidade_padrao ?? existing?.unidade_padrao ?? "UN", 6) || "UN",
    aliquota_icms_padrao: optionalAliquota(body.aliquota_icms_padrao ?? existing?.aliquota_icms_padrao, "Alíquota do ICMS"),
    aliquota_pis_padrao: optionalAliquota(body.aliquota_pis_padrao ?? existing?.aliquota_pis_padrao, "Alíquota do PIS"),
    aliquota_cofins_padrao: optionalAliquota(body.aliquota_cofins_padrao ?? existing?.aliquota_cofins_padrao, "Alíquota da COFINS"),
  };
}

async function finalizeAuthorized(tables, profile, doc, protocolo, protXml) {
  const xmlAutorizado =
    '<nfeProc xmlns="' + NS + '" versao="4.00">' +
    doc.xml_assinado.replace(/^<\?xml[^>]*\?>/, "") +
    (protXml ?? "") +
    "</nfeProc>";
  const pdf = generateDanfePdf(xmlAutorizado);
  const updated = await updateDocument(tables, doc.$id, {
    status: "autorizada",
    protocolo,
    xml_autorizado: xmlAutorizado,
    pdf_base64: pdf.toString("base64"),
    autorizado_em: new Date().toISOString(),
    erro_codigo: null,
    erro_mensagem: null,
  });
  await audit(tables, profile, {
    documento_id: doc.$id,
    ordem_servico_id: doc.ordem_servico_id,
    tipo: "emissao_nfe",
    resultado: "autorizada",
    codigo: doc.chave_acesso,
  });
  return updated;
}

function itensFiscais(items, config, overrides) {
  const porId = new Map((overrides ?? []).map((item) => [item.item_id, item]));
  return items
    .filter((item) => item.tipo === "peca")
    .map((item) => {
      const extra = porId.get(item.$id) ?? {};
      const unit = item.valor_unitario_centavos != null
        ? Number(item.valor_unitario_centavos)
        : Math.round(Number(item.valor_unitario ?? 0) * 100);
      const fiscal = {
        codigo: extra.codigo ?? item.peca_id ?? null,
        descricao: item.descricao,
        quantidade: Number(item.quantidade ?? 1),
        valorCentavos: Math.round(Number(item.quantidade ?? 1) * unit),
        ncm: digits(extra.ncm ?? config.ncm_padrao),
        cfop: digits(extra.cfop ?? config.cfop_padrao),
        csosn: digits(extra.csosn ?? config.csosn_padrao) || null,
        cst_icms: digits(extra.cst_icms ?? config.cst_icms_padrao) || null,
        origem: String(extra.origem ?? config.origem_padrao ?? "0"),
        unidade: extra.unidade ?? config.unidade_padrao ?? "UN",
        aliquota_icms: extra.aliquota_icms ?? config.aliquota_icms_padrao,
      };
      if (!/^\d{8}$/.test(fiscal.ncm)) {
        fail(422, "nfe_item_ncm_missing", "Informe o NCM (8 dígitos) da peça \"" + item.descricao + "\" ou um NCM padrão nas Configurações.");
      }
      if (!/^\d{4}$/.test(fiscal.cfop)) {
        fail(422, "validation_error", "CFOP inválido para a peça \"" + item.descricao + "\".");
      }
      return fiscal;
    })
    .filter((item) => item.valorCentavos > 0);
}

async function emitNfe({ tables, profile, orderId, body, settings, transport, env, now }) {
  requireActive(settings);
  if (!profile.podeGravar) {
    fail(423, "subscription_read_only", "A assinatura está bloqueada ou o teste grátis venceu.");
  }
  const officeId = profile.oficina.id;
  const configFiscal = await getConfig(tables, officeId).catch((error) => {
    if (error?.code === "nfse_schema_not_configured") schemaFailNfe();
    throw error;
  });
  if (!configFiscal) fail(409, "nfe_not_configured", "Preencha o cadastro fiscal da oficina antes de emitir.");
  if (!configFiscal.cert_cifrado) fail(409, "nfe_certificate_missing", "Envie o certificado A1 da oficina antes de emitir.");
  const config = await getNfeConfig(tables, officeId);
  if (!config) {
    fail(409, "nfe_not_configured", "Preencha a configuração da NF-e (inscrição estadual, UF e dados fiscais das peças) em Configurações.");
  }
  const autorizador = autorizadorDaUf(config.uf, settings.ambiente);
  if (!autorizador) fail(409, "nfe_uf_unsupported", "UF sem autorizador NF-e configurado: " + config.uf);

  const { order, items } = await loadOrder(tables, officeId, orderId);
  if (order.status !== "entregue") {
    fail(409, "order_not_delivered", "A NF-e só pode ser emitida de uma OS entregue.");
  }
  const itens = itensFiscais(items, config, body.itens_fiscais);
  if (!itens.length) {
    fail(422, "no_parts_value", "Esta OS não tem peças com valor para emitir NF-e (mão de obra vai na NFS-e).");
  }
  const destinatario = body.destinatario ?? {};
  const documento = digits(destinatario.documento);
  if (!(documento.length === 11 ? isValidCpf(documento) : isValidCnpj(documento))) {
    fail(422, "invalid_taker_document", "Informe um CPF ou CNPJ válido do cliente (destinatário).");
  }
  const nome = requiredText(destinatario.nome, "Nome do cliente (destinatário)", 300);
  const endereco = destinatario.endereco ?? {};
  const enderecoFiscal = {
    logradouro: optionalText(endereco.logradouro, 255),
    numero: optionalText(endereco.numero, 60),
    complemento: optionalText(endereco.complemento, 156),
    bairro: optionalText(endereco.bairro, 60),
    municipio_ibge: digits(endereco.municipio_ibge) || null,
    municipio_nome: optionalText(endereco.municipio_nome, 60),
    cep: digits(endereco.cep) || null,
    telefone: digits(endereco.telefone) || null,
  };
  if (!enderecoFiscal.logradouro || !enderecoFiscal.numero || !enderecoFiscal.bairro ||
      !/^\d{7}$/.test(enderecoFiscal.municipio_ibge ?? "") || !/^\d{8}$/.test(enderecoFiscal.cep ?? "")) {
    fail(422, "nfe_address_missing", "A NF-e exige o endereço completo do cliente (logradouro, número, bairro, município IBGE e CEP).");
  }
  if (!configFiscal.logradouro || !configFiscal.numero || !configFiscal.bairro || !configFiscal.cep) {
    fail(409, "nfe_not_configured", "Complete o endereço da oficina no cadastro fiscal antes de emitir NF-e.");
  }

  const existing = await documentsForOrder(tables, officeId, orderId, settings.ambiente);
  const active = existing.find((doc) => ["autorizada", "enviada"].includes(doc.status));
  const { pfx, senha } = decryptCertificate(configFiscal, officeId, env);
  const parsed = parseCertificate(pfx, senha, now);
  if (parsed.cnpjs.length && !parsed.cnpjs.includes(digits(configFiscal.cnpj))) {
    fail(409, "certificate_cnpj_mismatch", "O certificado não pertence ao CNPJ do cadastro fiscal.");
  }

  let doc = active ?? null;
  if (doc?.status === "autorizada") return { doc, reused: true };

  if (!doc) {
    const serie = config.serie_nfe ?? 1;
    const numero = config.proximo_numero_nfe ?? 1;
    const codigoNumerico = randomInt(10000000, 99999999);
    const built = buildNfeXml({
      configFiscal,
      config,
      destinatario: {
        documento,
        nome,
        uf: String(destinatario.uf ?? config.uf).toUpperCase(),
        inscricao_estadual: destinatario.inscricao_estadual,
        email: optionalText(destinatario.email, 80),
        endereco: enderecoFiscal,
      },
      itens,
      serie,
      numero,
      codigoNumerico,
      tpAmb: settings.tpAmb,
      now,
      infoComplementar: order.numero ? "Ordem de servico " + order.numero : null,
    });
    const signed = signNfeXml(built.xml, built.infNFe, "NFe" + built.chave, parsed.certificatePem, parsed.privateKeyPem);
    const attempt = existing.length + 1;
    const docId = ID.unique();
    // Reserva série/número e grava o documento ANTES de falar com a SEFAZ:
    // retentativa consulta o protocolo da mesma chave, sem duplicar nota.
    const tx = await nfeCall(() => tables.createTransaction({ ttl: 60 }));
    try {
      await tables.createOperations({
        transactionId: tx.$id,
        operations: [
          {
            action: "update",
            databaseId: DB,
            tableId: NFE_TABLES.config,
            rowId: config.$id,
            data: { proximo_numero_nfe: numero + 1, atualizado_em: new Date().toISOString() },
          },
          {
            action: "create",
            databaseId: DB,
            tableId: NFE_TABLES.documentos,
            rowId: docId,
            data: {
              oficina_id: officeId,
              ordem_servico_id: orderId,
              ambiente: settings.ambiente,
              status: "enviada",
              chave_idempotencia: officeId + ":" + orderId + ":" + settings.ambiente + ":" + attempt,
              chave_acesso: built.chave,
              serie,
              numero,
              xml_assinado: signed,
              valor_pecas_centavos: built.totalCentavos,
              destinatario_documento: documento,
              destinatario_nome: nome,
              autorizador: autorizador.nome,
              uf: config.uf,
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
      if (isSchemaMissing(error)) schemaFailNfe();
      if (Number(error?.code) === 409) {
        fail(409, "nfe_conflict", "Outra emissão está em andamento para esta OS. Tente novamente em instantes.");
      }
      throw error;
    }
    doc = await nfeCall(() =>
      tables.getRow({ databaseId: DB, tableId: NFE_TABLES.documentos, rowId: docId }),
    );
    await audit(tables, profile, {
      documento_id: doc.$id, ordem_servico_id: orderId,
      tipo: "emissao_nfe", resultado: "enviada", codigo: built.chave,
    });
  } else {
    // Retentativa de envio incerto: consulta o protocolo da mesma chave.
    let check = null;
    try {
      const resposta = await transport({
        url: autorizador.urls.consulta,
        servico: "consulta",
        dadosXml:
          '<consSitNFe xmlns="' + NS + '" versao="4.00">' +
          "<tpAmb>" + settings.tpAmb + "</tpAmb><xServ>CONSULTAR</xServ>" +
          "<chNFe>" + doc.chave_acesso + "</chNFe></consSitNFe>",
        pfx,
        senha,
      });
      check = parseRetornoSefaz(resposta.text);
    } catch {
      check = null;
    }
    if (check?.protCStat === "100" || check?.cStat === "100") {
      const updated = await finalizeAuthorized(tables, profile, doc, check.protocolo, check.protXml);
      return { doc: updated, reused: true };
    }
    if (check && !["217", "101", "151", "155"].includes(check.cStat)) {
      fail(502, "nfe_uncertain", "Não foi possível confirmar se a nota já foi emitida. Tente novamente em instantes.");
    }
    if (check && ["101", "151", "155"].includes(check.cStat)) {
      await updateDocument(tables, doc.$id, { status: "cancelada", cancelado_em: new Date().toISOString() });
      fail(409, "nfe_cancelled", "A NF-e anterior desta OS consta cancelada na SEFAZ. Tente emitir novamente.");
    }
  }

  const lote =
    '<enviNFe xmlns="' + NS + '" versao="4.00"><idLote>' +
    String(doc.numero).padStart(15, "0") +
    "</idLote><indSinc>1</indSinc>" +
    doc.xml_assinado +
    "</enviNFe>";
  let response;
  try {
    response = await transport({
      url: autorizador.urls.autorizacao,
      servico: "autorizacao",
      dadosXml: lote,
      pfx,
      senha,
    });
  } catch {
    await audit(tables, profile, {
      documento_id: doc.$id, ordem_servico_id: orderId,
      tipo: "emissao_nfe", resultado: "erro_transporte",
    });
    fail(502, "nfe_uncertain", "A conexão com a SEFAZ falhou. Tente emitir novamente: o sistema confere o protocolo antes de duplicar a nota.");
  }
  let retorno = parseRetornoSefaz(response.text);
  if (retorno.cStat === "103" && retorno.nRec) {
    // Lote recebido sem processamento síncrono: consulta o recibo.
    const consulta = await transport({
      url: autorizador.urls.retAutorizacao,
      servico: "retAutorizacao",
      dadosXml:
        '<consReciNFe xmlns="' + NS + '" versao="4.00"><tpAmb>' + settings.tpAmb +
        "</tpAmb><nRec>" + retorno.nRec + "</nRec></consReciNFe>",
      pfx,
      senha,
    });
    retorno = parseRetornoSefaz(consulta.text);
  }
  if (retorno.protCStat === "100") {
    const updated = await finalizeAuthorized(tables, profile, doc, retorno.protocolo, retorno.protXml);
    return { doc: updated, reused: false };
  }
  if (retorno.protCStat === "110" || retorno.protCStat === "205" || retorno.protCStat === "301" || retorno.protCStat === "302") {
    const mensagem = retorno.protXMotivo || retorno.xMotivo || "Uso denegado pela SEFAZ.";
    await updateDocument(tables, doc.$id, {
      status: "denegada", erro_codigo: retorno.protCStat, erro_mensagem: mensagem,
    });
    fail(422, "nfe_denied", "A SEFAZ denegou a nota: " + mensagem);
  }
  if (retorno.protCStat || (retorno.cStat && retorno.cStat !== "104")) {
    const mensagem = retorno.protXMotivo || retorno.xMotivo || "Rejeição sem detalhe da SEFAZ.";
    await updateDocument(tables, doc.$id, {
      status: "rejeitada",
      erro_codigo: retorno.protCStat || retorno.cStat,
      erro_mensagem: mensagem,
    });
    await audit(tables, profile, {
      documento_id: doc.$id, ordem_servico_id: orderId,
      tipo: "emissao_nfe", resultado: "rejeitada", mensagem,
    });
    fail(422, "nfe_rejected", "A SEFAZ rejeitou a nota: " + mensagem);
  }
  fail(502, "nfe_uncertain", "A SEFAZ não confirmou a emissão. Tente novamente: o sistema confere o protocolo antes de duplicar a nota.");
}

async function cancelNfe({ tables, profile, documentId, body, settings, transport, env, now }) {
  requireActive(settings);
  const officeId = profile.oficina.id;
  let doc = null;
  try {
    doc = await nfeCall(() =>
      tables.getRow({ databaseId: DB, tableId: NFE_TABLES.documentos, rowId: documentId }),
    );
  } catch (error) {
    if (error?.code === "nfe_schema_not_configured") throw error;
    if (Number(error?.code) !== 404 && error?.type !== "row_not_found") throw error;
  }
  if (!doc || doc.oficina_id !== officeId) fail(404, "not_found", "Nota fiscal não encontrada.");
  if (doc.status === "cancelada") return doc;
  if (doc.status !== "autorizada" || !doc.chave_acesso || !doc.protocolo) {
    fail(409, "nfe_not_cancellable", "Só uma nota autorizada pode ser cancelada.");
  }
  const justificativa = requiredText(body.x_just ?? body.x_motivo, "Justificativa do cancelamento", 255);
  if (justificativa.length < 15) {
    fail(422, "validation_error", "A justificativa do cancelamento deve ter pelo menos 15 caracteres.");
  }
  const configFiscal = await getConfig(tables, officeId);
  if (!configFiscal?.cert_cifrado) fail(409, "nfe_certificate_missing", "Envie o certificado A1 da oficina antes de cancelar.");
  const autorizador = autorizadorDaUf(doc.uf, settings.ambiente);
  if (!autorizador) fail(409, "nfe_uf_unsupported", "UF sem autorizador NF-e configurado: " + doc.uf);
  const { pfx, senha } = decryptCertificate(configFiscal, officeId, env);
  const parsed = parseCertificate(pfx, senha, now);
  const built = buildCancelEventoXml({
    chave: doc.chave_acesso,
    cnpj: configFiscal.cnpj,
    protocolo: doc.protocolo,
    justificativa,
    tpAmb: settings.tpAmb,
    uf: doc.uf,
    now,
  });
  const signed = signNfeXml(built.xml, built.infEvento, built.id, parsed.certificatePem, parsed.privateKeyPem);
  let response;
  try {
    response = await transport({
      url: autorizador.urls.evento,
      servico: "evento",
      dadosXml:
        '<envEvento xmlns="' + NS + '" versao="1.00"><idLote>' +
        String(doc.numero).padStart(15, "0") + "</idLote>" + signed + "</envEvento>",
      pfx,
      senha,
    });
  } catch {
    fail(502, "nfe_uncertain", "A conexão com a SEFAZ falhou durante o cancelamento. Confira o status antes de repetir.");
  }
  const retorno = parseRetornoSefaz(response.text);
  if (["135", "155"].includes(retorno.eventoCStat)) {
    const pdf = doc.xml_autorizado
      ? generateDanfePdf(doc.xml_autorizado, { cancelada: true }).toString("base64")
      : doc.pdf_base64;
    const updated = await updateDocument(tables, doc.$id, {
      status: "cancelada",
      cancelado_em: new Date().toISOString(),
      cancelamento_motivo: justificativa,
      pdf_base64: pdf,
    });
    await audit(tables, profile, {
      documento_id: doc.$id, ordem_servico_id: doc.ordem_servico_id,
      tipo: "cancelamento_nfe", resultado: "cancelada", mensagem: justificativa,
    });
    return updated;
  }
  const mensagem = retorno.eventoXMotivo || retorno.xMotivo || "Cancelamento recusado pela SEFAZ.";
  await audit(tables, profile, {
    documento_id: doc.$id, ordem_servico_id: doc.ordem_servico_id,
    tipo: "cancelamento_nfe", resultado: "rejeitado", mensagem,
  });
  fail(422, "nfe_cancel_rejected", "A SEFAZ recusou o cancelamento: " + mensagem);
}

export function isKnownNfePath(method, path) {
  const parts = String(path ?? "/").split("?")[0].replace(/\/+$/, "").split("/").filter(Boolean);
  if (parts[0] === "fiscal" && parts[1] === "nfe" && parts[2] === "config" && parts.length === 3) {
    return ["GET", "POST"].includes(method);
  }
  if (parts[0] === "fiscal" && parts[1] === "nfe" && parts[2] === "documentos" && parts.length === 5) {
    return (parts[4] === "cancelar" && method === "POST") ||
      (parts[4] === "arquivo" && method === "GET");
  }
  if (parts[0] === "orders" && parts.length === 3 && parts[2] === "nfe") {
    return ["GET", "POST"].includes(method);
  }
  return false;
}

export async function handleNfeRoute({
  req,
  res,
  tables,
  profile,
  json,
  transport = sefazRequest,
  env = process.env,
  now = new Date(),
}) {
  const method = String(req.method ?? "GET").toUpperCase();
  const path = String(req.path ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  const body = parseBody(req);
  const settings = nfeSettings(env);
  ownerCheck(profile);
  completePlanCheck(profile);
  const officeId = profile.oficina.id;

  if (method === "GET" && path === "/fiscal/nfe/config") {
    let config = null;
    let configFiscal = null;
    let schemaPronto = true;
    try {
      config = await getNfeConfig(tables, officeId);
      configFiscal = await getConfig(tables, officeId);
    } catch (error) {
      if (error?.code !== "nfe_schema_not_configured" && error?.code !== "nfse_schema_not_configured") throw error;
      schemaPronto = false;
    }
    return json(res, req, {
      ok: true,
      data: {
        ativa: settings.ativa,
        ambiente: settings.ambiente,
        schema_pronto: schemaPronto,
        ufs_suportadas: ufsSuportadas(),
        cadastro_fiscal_pronto: Boolean(configFiscal),
        certificado_presente: Boolean(configFiscal?.cert_cifrado),
        config,
      },
    });
  }

  if (method === "POST" && path === "/fiscal/nfe/config") {
    const configFiscal = await getConfig(tables, officeId).catch((error) => {
      if (error?.code === "nfse_schema_not_configured") schemaFailNfe();
      throw error;
    });
    const existing = await getNfeConfig(tables, officeId);
    const data = normalizeNfeConfig(body, existing, configFiscal);
    const saved = existing
      ? await nfeCall(() =>
          tables.updateRow({
            databaseId: DB, tableId: NFE_TABLES.config, rowId: existing.$id,
            data: { ...data, atualizado_em: new Date().toISOString() },
          }),
        )
      : await nfeCall(() =>
          tables.createRow({
            databaseId: DB, tableId: NFE_TABLES.config, rowId: ID.unique(),
            data: {
              oficina_id: officeId, ...data,
              criado_em: new Date().toISOString(),
              atualizado_em: new Date().toISOString(),
            },
          }),
        );
    await audit(tables, profile, { tipo: "configuracao_nfe", resultado: "salva" });
    return json(res, req, { ok: true, data: saved });
  }

  if (parts[0] === "orders" && parts[2] === "nfe" && method === "GET") {
    let order = null;
    let items = [];
    let docs = [];
    let config = null;
    let configFiscal = null;
    let schemaPronto = true;
    try {
      ({ order, items } = await loadOrder(tables, officeId, parts[1]));
      docs = await documentsForOrder(tables, officeId, parts[1], settings.ambiente);
      config = await getNfeConfig(tables, officeId);
      configFiscal = await getConfig(tables, officeId);
    } catch (error) {
      if (error?.code !== "nfe_schema_not_configured" &&
          error?.code !== "nfse_schema_not_configured" && !isSchemaMissing(error)) throw error;
      schemaPronto = false;
    }
    return json(res, req, {
      ok: true,
      data: {
        ativa: settings.ativa,
        ambiente: settings.ambiente,
        schema_pronto: schemaPronto,
        entregue: order?.status === "entregue",
        valor_pecas_centavos: partsCents(items),
        cadastro_fiscal_pronto: Boolean(configFiscal),
        certificado_presente: Boolean(configFiscal?.cert_cifrado),
        config_nfe_pronta: Boolean(config),
        uf: config?.uf ?? null,
        documento: sanitizeDocument(docs[0] ?? null),
      },
    });
  }

  if (parts[0] === "orders" && parts[2] === "nfe" && method === "POST") {
    const { doc, reused } = await emitNfe({
      tables, profile, orderId: parts[1], body, settings, transport, env, now,
    });
    return json(res, req, { ok: true, data: sanitizeDocument(doc), reutilizada: reused });
  }

  if (parts[0] === "fiscal" && parts[1] === "nfe" && parts[2] === "documentos" &&
      parts[4] === "cancelar" && method === "POST") {
    const doc = await cancelNfe({
      tables, profile, documentId: parts[3], body, settings, transport, env, now,
    });
    return json(res, req, { ok: true, data: sanitizeDocument(doc) });
  }

  if (parts[0] === "fiscal" && parts[1] === "nfe" && parts[2] === "documentos" &&
      parts[4] === "arquivo" && method === "GET") {
    const tipo = String(req.query?.tipo ?? "xml");
    let doc = null;
    try {
      doc = await nfeCall(() =>
        tables.getRow({ databaseId: DB, tableId: NFE_TABLES.documentos, rowId: parts[3] }),
      );
    } catch (error) {
      if (error?.code === "nfe_schema_not_configured") throw error;
      if (Number(error?.code) !== 404 && error?.type !== "row_not_found") throw error;
    }
    if (!doc || doc.oficina_id !== officeId) fail(404, "not_found", "Nota fiscal não encontrada.");
    if (tipo === "pdf") {
      if (!doc.pdf_base64) fail(404, "not_found", "PDF da nota ainda não disponível.");
      return json(res, req, {
        ok: true,
        data: {
          nome: "nfe-" + (doc.numero ?? doc.$id) + ".pdf",
          mime: "application/pdf",
          conteudo_base64: doc.pdf_base64,
        },
      });
    }
    if (!doc.xml_autorizado) fail(404, "not_found", "XML da nota ainda não disponível.");
    return json(res, req, {
      ok: true,
      data: {
        nome: "nfe-" + (doc.numero ?? doc.$id) + ".xml",
        mime: "application/xml",
        conteudo_base64: Buffer.from(doc.xml_autorizado, "utf8").toString("base64"),
      },
    });
  }

  return null;
}
