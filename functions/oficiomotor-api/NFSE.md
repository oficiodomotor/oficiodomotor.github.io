# NFS-e Nacional direta ao Gov (SEFIN)

Emissão de NFS-e da **mão de obra** da OS entregue, direto na SEFIN Nacional
(leiaute 1.02, NT009), sem provedor pago. Peças não entram nesta nota
(documento estadual NF-e/NFC-e é fase posterior).

Estado padrão: **desligado**. Nada emite sem as três condições abaixo:
schema criado, variáveis configuradas e `NFSE_ATIVA=true`.

## Variáveis da Function `oficiomotor-api`

| Variável | Valor inicial | Observação |
| --- | --- | --- |
| `NFSE_ATIVA` | `false` | Só `true` liga cadastro de certificado, emissão e cancelamento |
| `NFSE_AMBIENTE` | `restrita` | `restrita` = produção restrita do Gov; `producao` só depois do piloto |
| `NFSE_CERT_ENCRYPTION_KEY` | (gerar) | 32 bytes em base64: `openssl rand -base64 32`. Nunca colar em chat/log. Trocar a chave invalida os certificados guardados |

## Tabelas no Appwrite (banco `6b15f77b001bcdeef805`)

Criar com os IDs exatos abaixo, **sem permissões para usuários** (só a chave
do servidor acessa; segurança por linha desligada).

### `om_config_fiscal`

| Atributo | Tipo | Obrigatório |
| --- | --- | --- |
| `oficina_id` | string(64) | sim |
| `cnpj` | string(14) | sim |
| `razao_social` | string(300) | sim |
| `inscricao_municipal` | string(15) | não |
| `regime` | string(16) | sim |
| `reg_ap_trib_sn` | string(2) | não |
| `reg_esp_trib` | string(2) | não |
| `codigo_municipio_ibge` | string(7) | sim |
| `uf` | string(2) | não |
| `cep` | string(8) | não |
| `logradouro` | string(255) | não |
| `numero` | string(60) | não |
| `complemento` | string(156) | não |
| `bairro` | string(60) | não |
| `email` | string(80) | não |
| `telefone` | string(20) | não |
| `codigo_servico` | string(6) | sim |
| `codigo_tributacao_municipal` | string(3) | não |
| `aliquota_iss` | float | não |
| `iss_retido` | boolean | não |
| `aliquota_simples` | float | não |
| `serie_dps` | integer | sim |
| `proximo_numero_dps` | integer | sim |
| `cst_ibs_cbs` | string(3) | não |
| `c_class_trib` | string(6) | não |
| `c_ind_op` | string(6) | não |
| `cert_cifrado` | string(300000) | não |
| `cert_iv` | string(64) | não |
| `cert_tag` | string(64) | não |
| `cert_versao_chave` | integer | não |
| `cert_cnpj` | string(14) | não |
| `cert_validade_inicio` | datetime | não |
| `cert_validade_fim` | datetime | não |
| `cert_fingerprint` | string(64) | não |
| `cert_enviado_em` | datetime | não |
| `criado_em` | datetime | sim |
| `atualizado_em` | datetime | sim |

Índice único: `oficina_id`.

### `om_documentos_fiscais`

| Atributo | Tipo | Obrigatório |
| --- | --- | --- |
| `oficina_id` | string(64) | sim |
| `ordem_servico_id` | string(64) | sim |
| `ambiente` | string(16) | sim |
| `status` | string(24) | sim |
| `chave_idempotencia` | string(255) | sim |
| `dps_id` | string(45) | sim |
| `dps_serie` | integer | sim |
| `dps_numero` | integer | sim |
| `dps_xml_assinado` | string(100000) | sim |
| `valor_mao_de_obra_centavos` | integer | sim |
| `tomador_documento` | string(14) | sim |
| `tomador_nome` | string(300) | sim |
| `descricao_servico` | string(2000) | não |
| `chave_acesso` | string(50) | não |
| `numero_nfse` | string(32) | não |
| `xml_autorizado` | string(200000) | não |
| `pdf_base64` | string(500000) | não |
| `erro_codigo` | string(32) | não |
| `erro_mensagem` | string(500) | não |
| `cancelamento_motivo` | string(255) | não |
| `autorizado_em` | datetime | não |
| `cancelado_em` | datetime | não |
| `criado_em` | datetime | sim |
| `atualizado_em` | datetime | sim |

Índices únicos: `chave_idempotencia`, `dps_id`.
Índice comum: `oficina_id` + `ordem_servico_id`.

### `om_eventos_fiscais` (auditoria)

| Atributo | Tipo | Obrigatório |
| --- | --- | --- |
| `oficina_id` | string(64) | sim |
| `documento_id` | string(64) | não |
| `ordem_servico_id` | string(64) | não |
| `tipo` | string(32) | sim |
| `ator_usuario_id` | string(64) | sim |
| `resultado` | string(32) | sim |
| `codigo` | string(64) | não |
| `mensagem` | string(500) | não |
| `criado_em` | datetime | sim |

Índice comum: `oficina_id` + `criado_em`.

## Segurança do certificado

- O A1 (arquivo + senha) é cifrado com AES-256-GCM; a chave fica só na
  variável da Function. O texto cifrado é amarrado ao `oficina_id` (AAD).
- Certificado/senha nunca aparecem em log, resposta da API ou exportação.
- Só o dono da oficina (plano Completo) configura, envia certificado, emite
  e cancela. Funcionário não vê a seção fiscal.
- O CNPJ do certificado precisa ser o mesmo do cadastro fiscal.

## Idempotência

O número da DPS é reservado e o documento é gravado **antes** do envio.
Se a resposta do Gov se perder, a retentativa consulta `GET /dps/{id}`
antes de reenviar a mesma DPS — não emite nota duplicada.

## Ativação (piloto)

1. Criar as três tabelas e índices acima.
2. Criar as variáveis com `NFSE_ATIVA=false` e `NFSE_AMBIENTE=restrita`.
3. Ligar `NFSE_ATIVA=true` mantendo `restrita`: cadastrar a oficina piloto,
   enviar o A1 e emitir uma nota de teste na produção restrita.
4. Conferir autorização, DANFSe, XML e cancelamento no ambiente restrito.
5. Só então trocar `NFSE_AMBIENTE=producao` (a série/numeração da DPS de
   produção deve ser conferida com o contador antes da primeira nota real).
