import { useEffect, useState } from 'react'
import { invokeApi } from '../lib/appwrite'
import { formatarMoeda } from '../lib/formatos'

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base focus:border-orange-500 focus:outline-none'
const botao =
  'rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white hover:bg-orange-600 disabled:opacity-60'
const botaoSecundario =
  'rounded-lg border border-gray-300 px-4 py-2 font-semibold text-gray-700 disabled:opacity-60'
const rotulo = 'block text-sm font-medium text-gray-700'

type DocumentoNfe = {
  $id: string
  status: string
  numero?: number | null
  chave_acesso?: string | null
  erro_mensagem?: string | null
  tem_xml?: boolean
  tem_pdf?: boolean
}

type EstadoNfe = {
  ativa: boolean
  ambiente: string
  schema_pronto: boolean
  entregue: boolean
  valor_pecas_centavos: number
  cadastro_fiscal_pronto?: boolean
  certificado_presente?: boolean
  config_nfe_pronta?: boolean
  documento: DocumentoNfe | null
}

function baixarBase64(nome: string, mime: string, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (caractere) => caractere.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = nome
  link.click()
  URL.revokeObjectURL(url)
}

export default function NfeOS({
  ordemId,
  clienteNome,
  entregue,
  dono,
  planoCompleto,
}: {
  ordemId: string
  clienteNome: string
  entregue: boolean
  dono: boolean
  planoCompleto: boolean
}) {
  const [estado, setEstado] = useState<EstadoNfe | null>(null)
  const [form, setForm] = useState<Record<string, string>>({ nome: clienteNome })
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [carregando, setCarregando] = useState(false)
  const [erroCarregamento, setErroCarregamento] = useState('')

  async function carregar() {
    if (!entregue || !dono || !planoCompleto) return
    setCarregando(true)
    try {
      const resposta = await invokeApi<{ data: EstadoNfe }>('GET', '/orders/' + ordemId + '/nfe')
      setEstado(resposta.data)
      setErroCarregamento('')
    } catch (causa) {
      setEstado(null)
      setErroCarregamento(
        causa instanceof Error ? causa.message : 'Não foi possível carregar o estado da NF-e desta OS.',
      )
    }
    setCarregando(false)
  }

  useEffect(() => {
    void carregar()
    // Recarrega quando a OS passa a entregue sem sair da tela.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordemId, entregue, dono, planoCompleto])

  if (!entregue) return null
  const documento = estado?.documento ?? null
  const semPecas = Boolean(estado && estado.schema_pronto && estado.valor_pecas_centavos <= 0)
  const faltaCadastro = Boolean(estado && estado.cadastro_fiscal_pronto === false)
  const faltaCertificado = Boolean(
    estado && estado.cadastro_fiscal_pronto && estado.certificado_presente === false,
  )
  const faltaConfig = Boolean(
    estado && estado.cadastro_fiscal_pronto && estado.certificado_presente &&
      estado.config_nfe_pronta === false,
  )
  const podeEmitir = Boolean(
    estado && estado.ativa && estado.schema_pronto && !semPecas &&
      !faltaCadastro && !faltaCertificado && !faltaConfig,
  )

  function mudar(nome: string, valor: string) {
    setForm((atual) => ({ ...atual, [nome]: valor }))
  }

  async function emitir() {
    if (!window.confirm(
      'Emitir a NF-e das peças (' +
        formatarMoeda(estado!.valor_pecas_centavos / 100) +
        ') na SEFAZ? A mão de obra não entra nesta nota.',
    )) return
    setOcupado(true)
    setMsg('')
    setErro('')
    try {
      const resposta = await invokeApi<{ data: DocumentoNfe }>('POST', '/orders/' + ordemId + '/nfe', {
        destinatario: {
          documento: form.documento ?? '',
          nome: form.nome ?? '',
          uf: form.uf || undefined,
          endereco: {
            logradouro: form.logradouro ?? '',
            numero: form.numero ?? '',
            bairro: form.bairro ?? '',
            municipio_ibge: form.municipio_ibge ?? '',
            municipio_nome: form.municipio_nome ?? '',
            cep: form.cep ?? '',
          },
        },
      })
      setMsg('NF-e autorizada' + (resposta.data.numero ? ' — número ' + resposta.data.numero : '') + '.')
      await carregar()
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível emitir a NF-e.')
      await carregar()
    }
    setOcupado(false)
  }

  async function baixar(tipo: 'xml' | 'pdf') {
    if (!documento) return
    setOcupado(true)
    setErro('')
    try {
      const resposta = await invokeApi<{
        data: { nome: string; mime: string; conteudo_base64: string }
      }>('GET', '/fiscal/nfe/documentos/' + documento.$id + '/arquivo?tipo=' + tipo)
      baixarBase64(resposta.data.nome, resposta.data.mime, resposta.data.conteudo_base64)
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível baixar o arquivo.')
    }
    setOcupado(false)
  }

  async function cancelar() {
    if (!documento) return
    const motivo = window.prompt(
      'Justificativa do cancelamento (pelo menos 15 caracteres):',
      'Erro na emissão da nota fiscal',
    )
    if (!motivo) return
    setOcupado(true)
    setMsg('')
    setErro('')
    try {
      await invokeApi('POST', '/fiscal/nfe/documentos/' + documento.$id + '/cancelar', {
        x_just: motivo,
      })
      setMsg('NF-e cancelada.')
      await carregar()
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível cancelar a NF-e.')
    }
    setOcupado(false)
  }

  const avisoConfig = faltaCadastro
    ? 'Falta preencher o cadastro fiscal da oficina e enviar o certificado A1 em Configurações → Nota fiscal de serviço (NFS-e).'
    : faltaCertificado
      ? 'O cadastro fiscal está salvo, mas falta enviar o certificado A1 em Configurações → Nota fiscal de serviço (NFS-e).'
      : faltaConfig
        ? 'Falta preencher a configuração da NF-e (inscrição estadual, UF e dados fiscais das peças) em Configurações → Nota fiscal das peças (NF-e).'
        : null

  return (
    <div className="ofm-os-summary space-y-3">
      <h2 className="text-lg font-bold text-gray-800">Nota fiscal das peças (NF-e)</h2>
      {estado && (
        <p className="text-sm text-gray-600">
          Peças desta OS: {formatarMoeda(estado.valor_pecas_centavos / 100)}.
          A mão de obra não entra nesta nota.
        </p>
      )}
      {msg && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">{msg}</p>}
      {erro && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{erro}</p>}

      {!dono && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Somente o dono da oficina pode emitir a NF-e. Peça ao dono para abrir esta OS
          com a conta dele.
        </p>
      )}
      {dono && !planoCompleto && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          A NF-e faz parte do Plano Completo. Esta oficina ainda não está nesse plano,
          por isso o botão de emissão não é liberado.
        </p>
      )}
      {dono && planoCompleto && carregando && !estado && (
        <p className="text-sm text-gray-600" role="status">Carregando a NF-e desta OS…</p>
      )}
      {dono && planoCompleto && erroCarregamento && (
        <div className="space-y-2">
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">
            Não foi possível carregar a NF-e desta OS: {erroCarregamento}
          </p>
          <button className={botaoSecundario} onClick={() => void carregar()} disabled={carregando}>
            Tentar novamente
          </button>
        </div>
      )}
      {semPecas && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Esta OS não tem peça com valor, por isso não há NF-e para emitir.
          A mão de obra vai na NFS-e.
        </p>
      )}
      {estado && !estado.schema_pronto && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          As tabelas da NF-e do servidor não estão acessíveis ou estão incompletas.
          A emissão libera depois que essa configuração for concluída.
        </p>
      )}
      {avisoConfig && estado?.schema_pronto && !semPecas && (
        <div className="space-y-2">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
            {avisoConfig} Depois o botão de emissão libera nesta OS.
          </p>
          <button className={botao + ' w-full'} disabled>
            Emitir NF-e das peças
          </button>
        </div>
      )}

      {documento?.status === 'autorizada' && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-green-800">
            NF-e autorizada{documento.numero ? ' — número ' + documento.numero : ''}.
          </p>
          {documento.chave_acesso && (
            <p className="break-all text-xs text-gray-500">Chave: {documento.chave_acesso}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {documento.tem_pdf && (
              <button className={botaoSecundario} onClick={() => baixar('pdf')} disabled={ocupado}>
                Baixar PDF (DANFE)
              </button>
            )}
            {documento.tem_xml && (
              <button className={botaoSecundario} onClick={() => baixar('xml')} disabled={ocupado}>
                Baixar XML
              </button>
            )}
            <button className={botaoSecundario} onClick={cancelar} disabled={ocupado}>
              Cancelar nota
            </button>
          </div>
        </div>
      )}
      {documento?.status === 'cancelada' && (
        <p className="text-sm font-medium text-gray-700">A NF-e desta OS foi cancelada.</p>
      )}
      {documento?.status === 'denegada' && (
        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">
          A SEFAZ denegou a última nota{documento.erro_mensagem ? ': ' + documento.erro_mensagem : ''}.
        </p>
      )}
      {documento?.status === 'rejeitada' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          A última tentativa foi rejeitada pela SEFAZ
          {documento.erro_mensagem ? ': ' + documento.erro_mensagem : ''}. Corrija e tente de novo.
        </p>
      )}
      {documento?.status === 'enviada' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Envio anterior sem confirmação. Ao tentar de novo, o sistema confere o protocolo
          na SEFAZ antes de emitir outra nota.
        </p>
      )}

      {estado && (!documento || ['rejeitada', 'enviada', 'cancelada'].includes(documento.status)) && (
        podeEmitir ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={rotulo}>CPF ou CNPJ do cliente
                <input className={campo} value={form.documento ?? ''} onChange={(e) => mudar('documento', e.target.value)} inputMode="numeric" />
              </label>
              <label className={rotulo}>Nome do cliente na nota
                <input className={campo} value={form.nome ?? ''} onChange={(e) => mudar('nome', e.target.value)} />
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
              <label className={rotulo}>CEP
                <input className={campo} value={form.cep ?? ''} onChange={(e) => mudar('cep', e.target.value)} inputMode="numeric" />
              </label>
              <label className={rotulo}>Código IBGE do município (7 dígitos)
                <input className={campo} value={form.municipio_ibge ?? ''} onChange={(e) => mudar('municipio_ibge', e.target.value)} inputMode="numeric" />
              </label>
              <label className={rotulo}>Nome do município
                <input className={campo} value={form.municipio_nome ?? ''} onChange={(e) => mudar('municipio_nome', e.target.value)} />
              </label>
              <label className={rotulo}>UF do cliente
                <input className={campo} value={form.uf ?? ''} onChange={(e) => mudar('uf', e.target.value.toUpperCase())} maxLength={2} />
              </label>
            </div>
            <button className={botao + ' w-full'} onClick={emitir} disabled={ocupado}>
              Emitir NF-e das peças
            </button>
          </div>
        ) : !semPecas && !avisoConfig ? (
          <p className="text-sm text-gray-600">
            A emissão está desligada no servidor. A configuração fica em Configurações.
          </p>
        ) : null
      )}
    </div>
  )
}
