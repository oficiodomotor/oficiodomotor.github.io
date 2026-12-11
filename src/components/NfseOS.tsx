import { useEffect, useState } from 'react'
import { invokeApi } from '../lib/appwrite'
import { formatarMoeda } from '../lib/formatos'

const campo =
  'w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base focus:border-orange-500 focus:outline-none'
const botao =
  'rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white hover:bg-orange-600 disabled:opacity-60'
const botaoSecundario =
  'rounded-lg border border-gray-300 px-4 py-2 font-semibold text-gray-700 disabled:opacity-60'

type DocumentoFiscal = {
  $id: string
  status: string
  numero_nfse?: string | null
  chave_acesso?: string | null
  erro_mensagem?: string | null
  tem_xml?: boolean
  tem_pdf?: boolean
}

type EstadoNfse = {
  ativa: boolean
  ambiente: string
  schema_pronto: boolean
  entregue: boolean
  valor_mao_de_obra_centavos: number
  cadastro_fiscal_pronto?: boolean
  certificado_presente?: boolean
  documento: DocumentoFiscal | null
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

export default function NfseOS({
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
  const [estado, setEstado] = useState<EstadoNfse | null>(null)
  const [documentoCliente, setDocumentoCliente] = useState('')
  const [nomeCliente, setNomeCliente] = useState(clienteNome)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [carregando, setCarregando] = useState(false)
  const [erroCarregamento, setErroCarregamento] = useState('')

  async function carregar() {
    if (!entregue || !dono || !planoCompleto) return
    setCarregando(true)
    try {
      const resposta = await invokeApi<{ data: EstadoNfse }>(
        'GET',
        '/orders/' + ordemId + '/nfse',
      )
      setEstado(resposta.data)
      setErroCarregamento('')
    } catch (causa) {
      setEstado(null)
      setErroCarregamento(
        causa instanceof Error
          ? causa.message
          : 'Não foi possível carregar o estado da NFS-e desta OS.',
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
  const semMaoDeObra = Boolean(estado && estado.schema_pronto && estado.valor_mao_de_obra_centavos <= 0)
  const faltaCadastro = Boolean(estado && estado.cadastro_fiscal_pronto === false)
  const faltaCertificado = Boolean(
    estado && estado.cadastro_fiscal_pronto && estado.certificado_presente === false,
  )
  const podeEmitir = Boolean(
    estado &&
      estado.ativa &&
      estado.schema_pronto &&
      !semMaoDeObra &&
      !faltaCadastro &&
      !faltaCertificado,
  )

  async function emitir() {
    if (!window.confirm(
      'Emitir a nota da mão de obra (' +
        formatarMoeda(estado!.valor_mao_de_obra_centavos / 100) +
        ')? As peças não entram nesta nota.' +
        (estado!.ambiente !== 'producao'
          ? ' Atenção: estamos em modo de teste, então esta nota não vale como nota oficial.'
          : ''),
    )) return
    setOcupado(true)
    setMsg('')
    setErro('')
    try {
      const resposta = await invokeApi<{ data: DocumentoFiscal }>(
        'POST',
        '/orders/' + ordemId + '/nfse',
        { tomador: { documento: documentoCliente, nome: nomeCliente } },
      )
      setMsg('Nota da mão de obra emitida' + (resposta.data.numero_nfse ? ' — número ' + resposta.data.numero_nfse : '') + '.')
      await carregar()
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível emitir a NFS-e.')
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
      }>('GET', '/fiscal/documentos/' + documento.$id + '/arquivo?tipo=' + tipo)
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
      await invokeApi('POST', '/fiscal/documentos/' + documento.$id + '/cancelar', {
        c_motivo: '1',
        x_motivo: motivo,
      })
      setMsg('NFS-e cancelada.')
      await carregar()
    } catch (causa) {
      setErro(causa instanceof Error ? causa.message : 'Não foi possível cancelar a NFS-e.')
    }
    setOcupado(false)
  }

  return (
    <div className="ofm-os-summary space-y-3">
      <h2 className="text-lg font-bold text-gray-800">Nota da mão de obra (NFS-e)</h2>
      {estado?.ativa && estado.ambiente !== 'producao' && (
        <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-800" role="status">
          <strong>Modo de teste:</strong> a nota emitida aqui é só para testar e{' '}
          <strong>não vale como nota oficial</strong>.
        </p>
      )}
      {estado && (
        <p className="text-sm text-gray-600">
          Valor da mão de obra nesta OS: {formatarMoeda(estado.valor_mao_de_obra_centavos / 100)}.
          É só esse valor que vai nesta nota; as peças têm nota separada.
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
      {semMaoDeObra && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Esta OS não tem mão de obra com valor, então não há nota de serviço para emitir.
          Se houver peças, elas vão na nota das peças, logo abaixo.
        </p>
      )}
      {estado && !estado.schema_pronto && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          Ainda estamos preparando esta parte do sistema. Não precisa fazer nada agora:
          volte mais tarde para emitir.
        </p>
      )}
      {faltaCadastro && estado?.schema_pronto && !semMaoDeObra && (
        <div className="space-y-2">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
            Antes de emitir, faltam os passos 1 e 2: preencher os dados da oficina e
            enviar o certificado A1. Faça isso em Configurações → Nota da mão de obra
            (NFS-e). Depois volte a esta OS e o botão libera.
          </p>
          <button className={botao + ' w-full'} disabled>
            Emitir nota da mão de obra
          </button>
        </div>
      )}
      {faltaCertificado && !semMaoDeObra && (
        <div className="space-y-2">
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
            Os dados da oficina já estão salvos (passo 1). Falta o passo 2: enviar o
            certificado A1 e a senha em Configurações → Nota da mão de obra (NFS-e).
            Depois volte a esta OS e o botão libera.
          </p>
          <button className={botao + ' w-full'} disabled>
            Emitir nota da mão de obra
          </button>
        </div>
      )}

      {documento?.status === 'autorizada' && (
        <div className="space-y-2">
          <p className="text-sm font-medium text-green-800">
            Nota da mão de obra emitida{documento.numero_nfse ? ' — número ' + documento.numero_nfse : ''}.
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
        <p className="text-sm font-medium text-gray-700">A nota da mão de obra desta OS foi cancelada.</p>
      )}

      {documento?.status === 'rejeitada' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          O Gov não aceitou a última tentativa
          {documento.erro_mensagem ? ': ' + documento.erro_mensagem : ''}. Corrija o dado indicado e tente de novo; nenhuma nota foi emitida nessa tentativa.
        </p>
      )}

      {documento?.status === 'enviada' && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800" role="status">
          A tentativa anterior ficou sem resposta do Gov. Ao tentar de novo, o sistema
          confere primeiro se a nota já saiu, para não emitir duas vezes.
        </p>
      )}

      {estado && (!documento || ['rejeitada', 'enviada', 'cancelada'].includes(documento.status)) && (
        podeEmitir ? (
          <div className="space-y-3">
            <label className="block text-sm font-medium text-gray-700">
              CPF ou CNPJ do cliente que vai receber a nota
              <input
                className={campo}
                value={documentoCliente}
                onChange={(e) => setDocumentoCliente(e.target.value)}
                inputMode="numeric"
              />
            </label>
            <label className="block text-sm font-medium text-gray-700">
              Nome do cliente na nota
              <input
                className={campo}
                value={nomeCliente}
                onChange={(e) => setNomeCliente(e.target.value)}
              />
            </label>
            <button className={botao + ' w-full'} onClick={emitir} disabled={ocupado}>
              Emitir nota da mão de obra
            </button>
          </div>
        ) : !semMaoDeObra && !faltaCadastro && !faltaCertificado ? (
          <p className="text-sm text-gray-600">
            A emissão ainda não foi liberada neste sistema. Enquanto isso, você já pode
            deixar os passos 1 e 2 prontos em Configurações.
          </p>
        ) : null
      )}
    </div>
  )
}
