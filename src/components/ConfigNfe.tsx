import { useEffect, useState, type FormEvent } from 'react'
import { invokeApi } from '../lib/appwrite'

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base focus:border-orange-500 focus:outline-none'
const botao =
  'rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white hover:bg-orange-600 disabled:opacity-60'
const rotulo = 'block text-sm font-medium text-gray-700'

type ConfigNfeDados = {
  uf?: string
  inscricao_estadual?: string
  crt?: string
  municipio_nome?: string | null
  serie_nfe?: number
  ncm_padrao?: string | null
  cfop_padrao?: string
  csosn_padrao?: string | null
  cst_icms_padrao?: string | null
  origem_padrao?: string
  unidade_padrao?: string
  aliquota_icms_padrao?: number | null
}

type EstadoNfe = {
  ativa: boolean
  ambiente: string
  schema_pronto: boolean
  cadastro_fiscal_pronto?: boolean
  certificado_presente?: boolean
  config: ConfigNfeDados | null
}

export default function ConfigNfe() {
  const [estado, setEstado] = useState<EstadoNfe | null>(null)
  const [form, setForm] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function carregar() {
    try {
      const resposta = await invokeApi<{ data: EstadoNfe }>('GET', '/fiscal/nfe/config')
      setEstado(resposta.data)
      const config = resposta.data.config
      if (config) {
        setForm({
          uf: config.uf ?? '',
          inscricao_estadual: config.inscricao_estadual ?? '',
          crt: config.crt ?? '1',
          municipio_nome: config.municipio_nome ?? '',
          serie_nfe: String(config.serie_nfe ?? 1),
          ncm_padrao: config.ncm_padrao ?? '',
          cfop_padrao: config.cfop_padrao ?? '5102',
          csosn_padrao: config.csosn_padrao ?? '102',
          cst_icms_padrao: config.cst_icms_padrao ?? '00',
          origem_padrao: config.origem_padrao ?? '0',
          unidade_padrao: config.unidade_padrao ?? 'UN',
          aliquota_icms_padrao:
            config.aliquota_icms_padrao != null ? String(config.aliquota_icms_padrao) : '',
        })
      }
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível carregar a configuração da NF-e.')
    }
  }

  useEffect(() => {
    void carregar()
  }, [])

  function mudar(nome: string, valor: string) {
    setForm((atual) => ({ ...atual, [nome]: valor }))
  }

  async function salvar(evento: FormEvent) {
    evento.preventDefault()
    setOcupado(true)
    setMsg('')
    setErro('')
    try {
      await invokeApi('POST', '/fiscal/nfe/config', {
        ...form,
        serie_nfe: Number(form.serie_nfe || 1),
        aliquota_icms_padrao: form.aliquota_icms_padrao || null,
      })
      setMsg('Configuração da NF-e salva.')
      await carregar()
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível salvar a configuração da NF-e.')
    }
    setOcupado(false)
  }

  return (
    <section className="ofm-settings-section space-y-3">
      <h2 className="text-lg font-bold text-gray-800">Nota fiscal das peças (NF-e)</h2>
      <p className="text-sm text-gray-600">
        Emissão direta na SEFAZ do estado, só das peças da OS entregue. Usa o mesmo
        cadastro fiscal e o mesmo certificado A1 da NFS-e.
      </p>
      {estado && !estado.ativa && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          A emissão está desligada no servidor. Você já pode preencher esta configuração;
          a emissão libera quando o recurso for ativado em homologação.
        </p>
      )}
      {estado && !estado.schema_pronto && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          As tabelas da NF-e ainda não foram criadas no banco. A configuração libera depois dessa etapa.
        </p>
      )}
      {estado?.ativa && (
        <p className="text-sm text-gray-600">
          Ambiente: {estado.ambiente === 'producao' ? 'produção' : 'homologação (testes da SEFAZ, sem valor fiscal)'}.
        </p>
      )}
      {estado && estado.schema_pronto && !estado.cadastro_fiscal_pronto && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Preencha primeiro o cadastro fiscal e envie o certificado A1 na seção da NFS-e acima.
        </p>
      )}
      {msg && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">{msg}</p>}
      {erro && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{erro}</p>}

      <form onSubmit={salvar} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={rotulo}>Inscrição estadual
            <input className={campo} value={form.inscricao_estadual ?? ''} onChange={(e) => mudar('inscricao_estadual', e.target.value)} inputMode="numeric" required />
          </label>
          <label className={rotulo}>UF
            <input className={campo} value={form.uf ?? ''} onChange={(e) => mudar('uf', e.target.value.toUpperCase())} maxLength={2} required />
          </label>
          <label className={rotulo}>Nome do município
            <input className={campo} value={form.municipio_nome ?? ''} onChange={(e) => mudar('municipio_nome', e.target.value)} />
          </label>
          <label className={rotulo}>CRT (regime)
            <select className={campo} value={form.crt ?? '1'} onChange={(e) => mudar('crt', e.target.value)}>
              <option value="1">1 — Simples Nacional</option>
              <option value="2">2 — MEI</option>
              <option value="3">3 — Regime normal</option>
            </select>
          </label>
          <label className={rotulo}>Série da NF-e
            <input className={campo} value={form.serie_nfe ?? '1'} onChange={(e) => mudar('serie_nfe', e.target.value)} inputMode="numeric" />
          </label>
          <label className={rotulo}>NCM padrão das peças (8 dígitos)
            <input className={campo} value={form.ncm_padrao ?? ''} onChange={(e) => mudar('ncm_padrao', e.target.value)} inputMode="numeric" />
          </label>
          <label className={rotulo}>CFOP padrão
            <input className={campo} value={form.cfop_padrao ?? '5102'} onChange={(e) => mudar('cfop_padrao', e.target.value)} inputMode="numeric" />
          </label>
          {(form.crt ?? '1') !== '3' ? (
            <label className={rotulo}>CSOSN padrão
              <input className={campo} value={form.csosn_padrao ?? '102'} onChange={(e) => mudar('csosn_padrao', e.target.value)} inputMode="numeric" />
            </label>
          ) : (
            <>
              <label className={rotulo}>CST do ICMS padrão
                <input className={campo} value={form.cst_icms_padrao ?? '00'} onChange={(e) => mudar('cst_icms_padrao', e.target.value)} inputMode="numeric" />
              </label>
              <label className={rotulo}>Alíquota do ICMS (%)
                <input className={campo} value={form.aliquota_icms_padrao ?? ''} onChange={(e) => mudar('aliquota_icms_padrao', e.target.value)} inputMode="decimal" />
              </label>
            </>
          )}
          <label className={rotulo}>Origem da mercadoria (0 a 8)
            <input className={campo} value={form.origem_padrao ?? '0'} onChange={(e) => mudar('origem_padrao', e.target.value)} inputMode="numeric" maxLength={1} />
          </label>
          <label className={rotulo}>Unidade padrão
            <input className={campo} value={form.unidade_padrao ?? 'UN'} onChange={(e) => mudar('unidade_padrao', e.target.value.toUpperCase())} maxLength={6} />
          </label>
        </div>
        <p className="text-sm text-gray-600">
          Confirme NCM, CFOP e CSOSN/CST com seu contador: eles mudam conforme a peça e o estado.
        </p>
        <button className={botao} type="submit" disabled={ocupado || !estado?.schema_pronto}>
          Salvar configuração da NF-e
        </button>
      </form>
    </section>
  )
}
