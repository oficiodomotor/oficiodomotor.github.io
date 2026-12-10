# NF-e das peças direta na SEFAZ (modelo 55)

Emissão de NF-e só das **peças** da OS entregue, direto no autorizador
SEFAZ da UF (leiaute 4.00), sem provedor pago. A mão de obra continua na
NFS-e (ver `NFSE.md`). Reaproveita o cadastro fiscal
(`om_config_fiscal`) e o certificado A1 cifrado da NFS-e.

Estado padrão: **desligado e em homologação**. Nada emite sem schema
criado, variáveis configuradas e `NFE_ATIVA=true`.

## Variáveis da Function `oficiomotor-api`

| Variável | Valor inicial | Observação |
| --- | --- | --- |
| `NFE_ATIVA` | `false` | Só `true` liga emissão e cancelamento |
| `NFE_AMBIENTE` | `homologacao` | `homologacao` = testes da SEFAZ, sem valor fiscal; `producao` só depois do piloto |

A chave de criptografia do certificado continua sendo
`NFSE_CERT_ENCRYPTION_KEY` (a mesma da NFS-e).

## Tabelas no Appwrite (banco `6b15f77b001bcdeef805`)

Criar com os IDs exatos abaixo, **sem permissões para usuários** (só a
chave do servidor acessa; segurança por linha desligada). Nesta etapa as
tabelas **não** foram criadas: é o passo manual pendente no console.

### `om_config_nfe`

| Atributo | Tipo | Obrigatório |
| --- | --- | --- |
| `oficina_id` | string(64) | sim |
| `uf` | string(2) | sim |
| `inscricao_estadual` | string(14) | sim |
| `crt` | string(1) | sim |
| `municipio_nome` | string(60) | não |
| `serie_nfe` | integer | sim |
| `proximo_numero_nfe` | integer | sim |
| `ncm_padrao` | string(8) | não |
| `cfop_padrao` | string(4) | sim |
| `csosn_padrao` | string(3) | não |
| `cst_icms_padrao` | string(2) | não |
| `origem_padrao` | string(1) | sim |
| `unidade_padrao` | string(6) | sim |
| `aliquota_icms_padrao` | float | não |
| `aliquota_pis_padrao` | float | não |
| `aliquota_cofins_padrao` | float | não |
| `criado_em` | datetime | sim |
| `atualizado_em` | datetime | sim |

Índice único: `oficina_id`.

### `om_documentos_nfe`

| Atributo | Tipo | Obrigatório |
| --- | --- | --- |
| `oficina_id` | string(64) | sim |
| `ordem_servico_id` | string(64) | sim |
| `ambiente` | string(16) | sim |
| `status` | string(24) | sim |
| `chave_idempotencia` | string(255) | sim |
| `chave_acesso` | string(44) | sim |
| `serie` | integer | sim |
| `numero` | integer | sim |
| `xml_assinado` | string(200000) | sim |
| `valor_pecas_centavos` | integer | sim |
| `destinatario_documento` | string(14) | sim |
| `destinatario_nome` | string(300) | sim |
| `autorizador` | string(16) | sim |
| `uf` | string(2) | sim |
| `protocolo` | string(32) | não |
| `xml_autorizado` | string(300000) | não |
| `pdf_base64` | string(500000) | não |
| `erro_codigo` | string(32) | não |
| `erro_mensagem` | string(500) | não |
| `cancelamento_motivo` | string(255) | não |
| `autorizado_em` | datetime | não |
| `cancelado_em` | datetime | não |
| `criado_em` | datetime | sim |
| `atualizado_em` | datetime | sim |

Índices únicos: `chave_idempotencia`, `chave_acesso`.
Índice comum: `oficina_id` + `ordem_servico_id`.

A auditoria reaproveita `om_eventos_fiscais` (tipos `emissao_nfe`,
`cancelamento_nfe`, `configuracao_nfe`).

## Autorizadores por UF

- **SVRS** (Sefaz Virtual do RS): AC, AL, AP, CE, DF, ES, PA, PB, PI,
  RJ, RN, RO, RR, SC, SE, TO.
- **SVAN** (Sefaz Virtual do Ambiente Nacional): MA.
- **SEFAZ própria**: AM, BA, GO, MG, MS, MT, PE, PR, RS, SP.

Cobertura: as 27 UFs têm autorizador e URLs 4.00 de homologação e
produção no código. As URLs seguem a relação oficial de serviços web do
Portal NF-e; confirmar no piloto de homologação da UF da oficina piloto
antes de qualquer nota de produção (algumas SEFAZ mudam caminho sem
aviso).

## Regras da emissão

- Só dono da oficina, plano Completo, OS entregue, só itens de peça.
- Dados fiscais da peça: padrão da oficina (NCM/CFOP/CSOSN ou CST/
  origem/unidade) com possibilidade de ajuste por item na chamada da API
  (`itens_fiscais`). NCM é obrigatório.
- Destinatário: CPF/CNPJ, nome e endereço completo (a NF-e exige).
- CRT 1/2 (Simples/MEI): ICMS por CSOSN; CRT 3: CST com alíquota.
  PIS/COFINS CST 49 no Simples, 01 com alíquota no regime normal.
- Idempotência: série/número reservados e documento gravado **antes**
  do envio; retentativa consulta o protocolo da mesma chave
  (`consSitNFe`) antes de reenviar. Rejeição/denegação gravam código e
  motivo da SEFAZ.
- Cancelamento por evento 110111 com justificativa de 15+ caracteres.
- DANFE em PDF simples gerado localmente do XML autorizado (não é o
  layout gráfico completo do manual do DANFE).

## Ativação (piloto)

1. Criar as duas tabelas e índices acima no Appwrite.
2. Criar as variáveis com `NFE_ATIVA=false` e
   `NFE_AMBIENTE=homologacao`.
3. Ligar `NFE_ATIVA=true` mantendo `homologacao`: oficina piloto com
   inscrição estadual, credenciamento NF-e na UF e A1 real emite nota de
   teste (destinatário sai como "NF-E EMITIDA EM AMBIENTE DE
   HOMOLOGACAO - SEM VALOR FISCAL").
4. Conferir autorização, DANFE, XML, rejeição e cancelamento em
   homologação; validar NCM/CFOP/CSOSN com o contador.
5. Só então trocar `NFE_AMBIENTE=producao`, conferindo série/numeração
   com o contador antes da primeira nota real.

> Nota: homologação não tem valor fiscal; nenhuma nota de produção deve ser emitida antes do piloto validado.
