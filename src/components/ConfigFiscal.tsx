import { useEffect, useState, type FormEvent } from 'react'
import { invokeApi } from '../lib/appwrite'

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base focus:border-orange-500 focus:outline-none'
const botao =
  'rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white hover:bg-orange-600 disabled:opacity-60'
const rotulo = 'block text-sm font-medium text-gray-700'

type ConfigFiscalDados = {
  cnpj?: string
  razao_social?: string
  inscricao_municipal?: string | null
  regime?: string
  codigo_municipio_ibge?: string
  uf?: string | null
  cep?: string | null
  logradouro?: string | null
  numero?: string | null
  complemento?: string | null
  bairro?: string | null
  email?: string | null
  telefone?: string | null
  codigo_servico?: string
  codigo_tributacao_municipal?: string | null
  aliquota_iss?: number | null
  iss_retido?: boolean
  aliquota_simples?: number | null
  serie_dps?: number
  certificado?: { presente: boolean; validade_fim?: string }
}

type EstadoFiscal = {
  ativa: boolean
  ambiente: string
  schema_pronto: boolean
  config: ConfigFiscalDados | null
}

function arquivoParaBase64(arquivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const leitor = new FileReader()
    leitor.onload = () => {
      const resultado = String(leitor.result ?? '')
      resolve(resultado.includes(',') ? resultado.split(',')[1] : resultado)
    }
    leitor.onerror = () => reject(new Error('Não foi possível ler o arquivo.'))
    leitor.readAsDataURL(arquivo)
  })
}

export default function ConfigFiscal() {
  const [estado, setEstado] = useState<EstadoFiscal | null>(null)
  const [form, setForm] = useState<Record<string, string>>({})
  const [issRetido, setIssRetido] = useState(false)
  const [senhaCert, setSenhaCert] = useState('')
  const [arquivoCert, setArquivoCert] = useState<File | null>(null)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function carregar() {
    try {
      const resposta = await invokeApi<{ data: EstadoFiscal }>('GET', '/fiscal/config')
      setEstado(resposta.data)
      const config = resposta.data.config
      if (config) {
        setForm({
          cnpj: config.cnpj ?? '',
          razao_social: config.razao_social ?? '',
          inscricao_municipal: config.inscricao_municipal ?? '',
          regime: config.regime ?? 'simples',
          codigo_municipio_ibge: config.codigo_municipio_ibge ?? '',
          uf: config.uf ?? '',
          cep: config.cep ?? '',
          logradouro: config.logradouro ?? '',
          numero: config.numero ?? '',
          complemento: config.complemento ?? '',
          bairro: config.bairro ?? '',
          email: config.email ?? '',
          telefone: config.telefone ?? '',
          codigo_servico: config.codigo_servico ?? '140101',
          codigo_tributacao_municipal: config.codigo_tributacao_municipal ?? '',
          aliquota_iss: config.aliquota_iss != null ? String(config.aliquota_iss) : '',
          aliquota_simples: config.aliquota_simples != null ? String(config.aliquota_simples) : '',
          serie_dps: String(config.serie_dps ?? 1),
        })
        setIssRetido(Boolean(config.iss_retido))
      }
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível carregar o cadastro fiscal.')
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
      await invokeApi('POST', '/fiscal/config', {
        ...form,
        iss_retido: issRetido,
        aliquota_iss: form.aliquota_iss || null,
        aliquota_simples: form.aliquota_simples || null,
        serie_dps: Number(form.serie_dps || 1),
      })
      setMsg('Cadastro fiscal salvo.')
      await carregar()
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível salvar o cadastro fiscal.')
    }
    setOcupado(false)
  }

  async function enviarCertificado() {
    if (!arquivoCert || !senhaCert) {
      setErro('Escolha o arquivo .pfx/.p12 do certificado A1 e informe a senha.')
      return
    }
    setOcupado(true)
    setMsg('')
    setErro('')
    try {
      const arquivoBase64 = await arquivoParaBase64(arquivoCert)
      await invokeApi('POST', '/fiscal/certificado', {
        arquivo_base64: arquivoBase64,
        senha: senhaCert,
      })
      setSenhaCert('')
      setArquivoCert(null)
      setMsg('Certificado guardado com criptografia. Ele nunca é exibido de volta.')
      await carregar()
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível enviar o certificado.')
    }
    setOcupado(false)
  }

  async function removerCertificado() {
    if (!window.confirm('Remover o certificado guardado? A emissão de NFS-e fica bloqueada até enviar outro.')) return
    setOcupado(true)
    setErro('')
    try {
      await invokeApi('DELETE', '/fiscal/certificado')
      setMsg('Certificado removido.')
      await carregar()
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível remover o certificado.')
    }
    setOcupado(false)
  }

  const certificado = estado?.config?.certificado

  return (
    <section className="ofm-settings-section space-y-3">
      <h2 className="text-lg font-bold text-gray-800">Nota fiscal de serviço (NFS-e)</h2>
      <p className="text-sm text-gray-600">
        Emissão direta no sistema nacional do Gov, só da mão de obra da OS entregue.
        Peças não entram nesta nota.
      </p>
      {estado && !estado.ativa && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          A emissão está desligada no servidor. Você já pode preencher o cadastro fiscal;
          o envio do certificado e a emissão liberam quando o recurso for ativado.
        </p>
      )}
      {estado && !estado.schema_pronto && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          As tabelas fiscais ainda não foram criadas no banco. O cadastro libera depois dessa etapa.
        </p>
      )}
      {estado?.ativa && (
        <p className="text-sm text-gray-600">
          Ambiente: {estado.ambiente === 'producao' ? 'produção' : 'produção restrita (testes do Gov)'}.
        </p>
      )}
      {msg && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">{msg}</p>}
      {erro && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{erro}</p>}

      <form onSubmit={salvar} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={rotulo}>CNPJ da oficina
            <input className={campo} value={form.cnpj ?? ''} onChange={(e) => mudar('cnpj', e.target.value)} inputMode="numeric" required />
          </label>
          <label className={rotulo}>Razão social
            <input className={campo} value={form.razao_social ?? ''} onChange={(e) => mudar('razao_social', e.target.value)} required />
          </label>
          <label className={rotulo}>Regime tributário
            <select className={campo} value={form.regime ?? 'simples'} onChange={(e) => mudar('regime', e.target.value)}>
              <option value="mei">MEI</option>
              <option value="simples">Simples Nacional (ME/EPP)</option>
              <option value="normal">Outro regime</option>
            </select>
          </label>
          <label className={rotulo}>Inscrição municipal (se tiver)
            <input className={campo} value={form.inscricao_municipal ?? ''} onChange={(e) => mudar('inscricao_municipal', e.target.value)} />
          </label>
          <label className={rotulo}>Código IBGE do município (7 dígitos)
            <input className={campo} value={form.codigo_municipio_ibge ?? ''} onChange={(e) => mudar('codigo_municipio_ibge', e.target.value)} inputMode="numeric" required />
          </label>
          <label className={rotulo}>UF
            <input className={campo} value={form.uf ?? ''} onChange={(e) => mudar('uf', e.target.value.toUpperCase())} maxLength={2} />
          </label>
          <label className={rotulo}>CEP
            <input className={campo} value={form.cep ?? ''} onChange={(e) => mudar('cep', e.target.value)} inputMode="numeric" />
          </label>
          <label className={rotulo}>Logradouro
            <input className={campo} value={form.logradouro ?? ''} onChange={(e) => mudar('logradouro', e.target.value)} />
          </label>
          <label className={rotulo}>Número
            <input className={campo} value={form.numero ?? ''} onChange={(e) => mudar('numero', e.target.value)} />
          </label>
          <label className={rotulo}>Bairro
            <input className={campo} value={form.bairro ?? ''} onChange={(e) => mudar('bairro', e.target.value)} />
          </label>
          <label className={rotulo}>Código nacional do serviço
            <input className={campo} value={form.codigo_servico ?? '140101'} onChange={(e) => mudar('codigo_servico', e.target.value)} inputMode="numeric" />
          </label>
          <label className={rotulo}>Alíquota do Simples (%) — se souber
            <input className={campo} value={form.aliquota_simples ?? ''} onChange={(e) => mudar('aliquota_simples', e.target.value)} inputMode="decimal" />
          </label>
          <label className={rotulo}>Alíquota do ISS (%) — se o município pedir
            <input className={campo} value={form.aliquota_iss ?? ''} onChange={(e) => mudar('aliquota_iss', e.target.value)} inputMode="decimal" />
          </label>
          <label className={rotulo}>Série da DPS
            <input className={campo} value={form.serie_dps ?? '1'} onChange={(e) => mudar('serie_dps', e.target.value)} inputMode="numeric" />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={issRetido} onChange={(e) => setIssRetido(e.target.checked)} />
          ISS retido pelo tomador
        </label>
        <button className={botao} type="submit" disabled={ocupado || !estado?.schema_pronto}>
          Salvar cadastro fiscal
        </button>
      </form>

      <div className="space-y-3 border-t border-gray-200 pt-3">
        <h3 className="font-semibold text-gray-800">Certificado digital A1</h3>
        {certificado?.presente ? (
          <p className="text-sm text-gray-700">
            Certificado guardado com criptografia
            {certificado.validade_fim
              ? ', válido até ' + new Date(certificado.validade_fim).toLocaleDateString('pt-BR')
              : ''}
            .
          </p>
        ) : (
          <p className="text-sm text-gray-600">
            Nenhum certificado guardado. Ele fica cifrado no servidor e nunca é exibido de volta.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={rotulo}>Arquivo .pfx ou .p12
            <input
              className={campo}
              type="file"
              accept=".pfx,.p12"
              onChange={(e) => setArquivoCert(e.target.files?.[0] ?? null)}
            />
          </label>
          <label className={rotulo}>Senha do certificado
            <input
              className={campo}
              type="password"
              value={senhaCert}
              onChange={(e) => setSenhaCert(e.target.value)}
              autoComplete="off"
            />
          </label>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={botao} type="button" onClick={enviarCertificado} disabled={ocupado || !estado?.ativa}>
            Enviar certificado
          </button>
          {certificado?.presente && (
            <button
              className="rounded-lg border border-gray-300 px-5 py-3 font-semibold text-gray-700 disabled:opacity-60"
              type="button"
              onClick={removerCertificado}
              disabled={ocupado}
            >
              Remover certificado
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
