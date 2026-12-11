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
      'Emitir a nota das peças (' +
        formatarMoeda(estado!.valor_pecas_centavos / 100) +
        ')? A mão de obra não entra nesta nota.' +
        (estado!.ambiente !== 'producao'
          ? ' Atenção: estamos em modo de teste, então esta nota não vale como nota oficial.'
          : ''),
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
      setMsg('Nota das peças emitida' + (resposta.data.numero ? ' — número ' + resposta.data.numero : '') + '.')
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
    ? 'Antes de emitir, faltam os passos 1 e 2: preencher os dados da oficina e enviar o certificado A1 em Configurações → Nota da mão de obra (NFS-e).'
    : faltaCertificado
      ? 'Os dados da oficina já estão salvos (passo 1). Falta o passo 2: enviar o certificado A1 em Configurações → Nota da mão de obra (NFS-e).'
      : faltaConfig
        ? 'Falta o passo 3: preencher os dados das peças (inscrição estadual, estado e códigos) em Configurações → Nota das peças (NF-e).'
        : null

  return (
    <div className="ofm-os-summary space-y-3">
      <h2 className="text-lg font-bold text-gray-800">Nota das peças (NF-e)</h2>
      {estado?.ativa && estado.ambiente !== 'producao' && (
        <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800" role="status">
          <strong>Modo de teste:</strong> a nota emitida aqui é só para testar e{' '}
          <strong>não vale como nota oficial</strong>.
        </p>
      )}
      {estado && (
        <p className="text-sm text-gray-600">
          Valor das peças nesta OS: {formatarMoeda(estado.valor_pecas_centavos / 100)}.
          É só esse valor que vai nesta nota; a mão de obra tem nota separada.
        </p>
      )}
      {msg && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">{msg}</p>}
      {erro && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">{erro}</p>}

      {!dono && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Somente o dono da oficina pode emitir esta nota. Peça ao dono para abrir esta OS
          com a conta dele.
        </p>
      )}
      {dono && !planoCompleto && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Emitir nota faz parte do Plano Completo. Esta oficina ainda não está nesse plano,
          por isso o botão de emissão fica bloqueado.
        </p>
      )}
      {dono && planoCompleto && carregando && !estado && (
        <p className="text-sm text-gray-600" role="status">Carregando a nota desta OS…</p>
      )}
      {dono && planoCompleto && erroCarregamento && (
        <div className="space-y-2">
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">
            Não foi possível carregar a nota desta OS: {erroCarregamento}
          </p>
          <button className={botaoSecundario} onClick={() => void carregar()} disabled={carregando}>
            Tentar novamente
          </button>
        </div>
      )}
      {semPecas && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Esta OS não tem peça com valor, então não há nota de peças para emitir.
          A mão de obra vai na nota de serviço, logo acima.
        </p>
      )}
      {estado && !estado.schema_pronto && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Ainda estamos preparando esta parte do sistema. Não precisa fazer nada agora:
          volte mais tarde para emitir.
        </p>
      )}
      {avisoConfig && estado?.schema_pronto && !semPecas && (
        <div className="space-y-2">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
            {avisoConfig} Depois volte a esta OS e o botão libera.
          </p>
          <button className={botao + ' w-full'} disabled>
            Emitir nota das peças
          </button>
        </div>
      )}

      {documento?.status === 'autorizada' && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-green-800">
            Nota das peças emitida{documento.numero ? ' — número ' + documento.numero : ''}.
          </p>
          {documento.chave_acesso && (
            <p className="break-all text-xs text-gray-500">Chave: {documento.chave_acesso}</p>
          )}
          <div className="flex flex-wrap gap-2">
            {documento.tem_pdf && (
              <button className={botaoSecundario} onClick={() => baixar('pdf')} disabled={ocupado}>
                Baixar PDF da nota
              </button>
            )}
            {documento.tem_xml && (
              <button className={botaoSecundario} onClick={() => baixar('xml')} disabled={ocupado}>
                Baixar XML (arquivo oficial da nota)
              </button>
            )}
            <button className={botaoSecundario} onClick={cancelar} disabled={ocupado}>
              Cancelar nota
            </button>
          </div>
        </div>
      )}
      {documento?.status === 'cancelada' && (
        <p className="text-sm font-medium text-gray-700">A nota das peças desta OS foi cancelada.</p>
      )}
      {documento?.status === 'denegada' && (
        <p className="rounded-lg bg-red-50 p-3 text-sm text-red-800" role="alert">
          A SEFAZ bloqueou a última nota (denegada){documento.erro_mensagem ? ': ' + documento.erro_mensagem : ''}.
        </p>
      )}
      {documento?.status === 'rejeitada' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          A SEFAZ não aceitou a última tentativa
          {documento.erro_mensagem ? ': ' + documento.erro_mensagem : ''}. Corrija o dado indicado e tente de novo; nenhuma nota foi emitida nessa tentativa.
        </p>
      )}
      {documento?.status === 'enviada' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          A tentativa anterior ficou sem resposta da SEFAZ. Ao tentar de novo, o sistema
          confere primeiro se a nota já saiu, para não emitir duas vezes.
        </p>
      )}

      {estado && (!documento || ['rejeitada', 'enviada', 'cancelada'].includes(documento.status)) && (
        podeEmitir ? (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className={rotulo}>CPF ou CNPJ do cliente que vai receber a nota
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
              <label className={rotulo}>Código da cidade do cliente (IBGE, 7 números)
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
              Emitir nota das peças
            </button>
          </div>
        ) : !semPecas && !avisoConfig ? (
          <p className="text-sm text-gray-600">
            A emissão ainda não foi liberada neste sistema. Enquanto isso, você já pode
            deixar os passos 1 a 3 prontos em Configurações.
          </p>
        ) : null
      )}
    </div>
  )
}
