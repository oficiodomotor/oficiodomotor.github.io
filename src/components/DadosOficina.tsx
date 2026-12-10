import { useState, type ChangeEvent } from 'react'
import { invokeApi } from '../lib/appwrite'
import {
  CONJUNTOS_EXPORTAVEIS,
  MODELO_CSV_CLIENTES_VEICULOS,
  MODELO_CSV_PECAS,
  baixarArquivo,
  lerCsv,
  linhasParaCsv,
  type ConjuntoExportavel,
  type LinhaDados,
} from '../lib/dadosOficina'

const botao = 'rounded-lg bg-orange-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-600 disabled:opacity-60'
const botaoSecundario = 'rounded-lg bg-gray-200 px-4 py-2.5 text-sm font-medium text-gray-800 disabled:opacity-60'

type RespostaExportacao = {
  ok: boolean
  conjunto: string
  colunas: string[]
  linhas: LinhaDados[]
  total_retornado: number
  tem_mais: boolean
  gerado_em: string
}

type DetalheImportacao = { linha: number; status: string; mensagem: string }
type RespostaImportacao = {
  ok: boolean
  confirmado: boolean
  resumo: Record<string, number>
  detalhes: DetalheImportacao[]
}

type TipoImportacao = 'clientes_veiculos' | 'pecas'

const LIMITE_POR_ARQUIVO = 500

async function exportarConjunto(conjunto: ConjuntoExportavel): Promise<RespostaExportacao> {
  const linhas: LinhaDados[] = []
  let colunas: string[] = []
  let deslocamento = 0
  let geradoEm = ''
  // Paginação no servidor: páginas de até 1000, teto de segurança no cliente.
  for (let pagina = 0; pagina < 20; pagina++) {
    const r = await invokeApi<RespostaExportacao>(
      'GET',
      `/workshop/export?conjunto=${conjunto}&limite=1000&deslocamento=${deslocamento}`,
    )
    colunas = r.colunas
    geradoEm = r.gerado_em
    linhas.push(...r.linhas)
    if (!r.tem_mais) {
      return { ...r, colunas, linhas, total_retornado: linhas.length, tem_mais: false, gerado_em: geradoEm }
    }
    deslocamento += r.linhas.length
  }
  throw new Error('Há registros demais para exportar de uma vez. Fale com o suporte.')
}

export default function DadosOficina({ planoCompleto }: { planoCompleto: boolean }) {
  const [ocupado, setOcupado] = useState('')
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [tipoImportacao, setTipoImportacao] = useState<TipoImportacao>('clientes_veiculos')
  const [linhasImportacao, setLinhasImportacao] = useState<Record<string, string>[] | null>(null)
  const [nomeArquivo, setNomeArquivo] = useState('')
  const [previa, setPrevia] = useState<RespostaImportacao | null>(null)
  const [resultado, setResultado] = useState<RespostaImportacao | null>(null)

  async function exportarCsv(conjunto: ConjuntoExportavel) {
    setOcupado('csv-' + conjunto); setErro(''); setMsg('')
    try {
      const r = await exportarConjunto(conjunto)
      baixarArquivo(`oficio-do-motor-${conjunto}.csv`, linhasParaCsv(r.linhas, r.colunas), 'text/csv;charset=utf-8')
      setMsg(`Exportação de ${conjunto.replace(/_/g, ' ')} concluída: ${r.total_retornado} registro(s).`)
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível exportar agora.')
    } finally { setOcupado('') }
  }

  async function exportarJson() {
    setOcupado('json'); setErro(''); setMsg('')
    try {
      const conjuntos = CONJUNTOS_EXPORTAVEIS.filter((c) => !c.completo || planoCompleto)
      const dados: Record<string, LinhaDados[]> = {}
      for (const c of conjuntos) dados[c.id] = (await exportarConjunto(c.id)).linhas
      baixarArquivo(
        'oficio-do-motor-meus-dados.json',
        JSON.stringify({ gerado_em: new Date().toISOString(), dados }, null, 2),
        'application/json;charset=utf-8',
      )
      setMsg('Arquivo JSON com os dados da sua oficina baixado.')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível exportar agora.')
    } finally { setOcupado('') }
  }

  async function lerArquivo(e: ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setErro(''); setMsg(''); setPrevia(null); setResultado(null)
    try {
      const texto = await arquivo.text()
      const { linhas } = lerCsv(texto)
      if (!linhas.length) throw new Error('O arquivo não tem linhas de dados além do cabeçalho.')
      if (linhas.length > LIMITE_POR_ARQUIVO) {
        throw new Error(`Importe no máximo ${LIMITE_POR_ARQUIVO} linhas por arquivo (este tem ${linhas.length}). Divida a planilha e tente de novo.`)
      }
      setLinhasImportacao(linhas)
      setNomeArquivo(arquivo.name)
      setOcupado('previa')
      const r = await invokeApi<RespostaImportacao>('POST', '/workshop/import', {
        tipo: tipoImportacao, linhas, confirmar: false,
      })
      setPrevia(r)
    } catch (err) {
      setLinhasImportacao(null)
      setErro(err instanceof Error ? err.message : 'Não foi possível ler o arquivo.')
    } finally { setOcupado('') }
  }

  async function confirmarImportacao() {
    if (!linhasImportacao) return
    setOcupado('importar'); setErro('')
    try {
      const r = await invokeApi<RespostaImportacao>('POST', '/workshop/import', {
        tipo: tipoImportacao, linhas: linhasImportacao, confirmar: true,
      })
      setResultado(r)
      setPrevia(null)
      setLinhasImportacao(null)
      setMsg('Importação concluída. Veja o resumo abaixo.')
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível importar agora.')
    } finally { setOcupado('') }
  }

  const detalhes = (resultado ?? previa)?.detalhes ?? []
  const comProblema = detalhes.filter((d) => d.status !== 'valida' && d.status !== 'importada')

  return (
    <section className="ofm-settings-section space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-gray-800">Meus dados: exportar e importar</h2>
        <p className="mt-1 text-sm text-gray-600">
          Os dados são da sua oficina. Exporte quando quiser, sem precisar pedir ao suporte,
          ou importe cadastros de uma planilha CSV. A importação nunca apaga nem sobrescreve
          cadastros existentes: duplicados são pulados e mostrados no resumo.
        </p>
      </div>

      {msg && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{msg}</p>}
      {erro && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{erro}</p>}

      <div className="space-y-2">
        <h3 className="font-semibold text-gray-800">Exportar (CSV por conjunto ou JSON completo)</h3>
        <div className="flex flex-wrap gap-2">
          {CONJUNTOS_EXPORTAVEIS.map((c) => (
            <button
              key={c.id}
              type="button"
              className={botaoSecundario}
              disabled={Boolean(ocupado) || (c.completo && !planoCompleto)}
              title={c.completo && !planoCompleto ? 'Disponível no Plano Completo' : undefined}
              onClick={() => void exportarCsv(c.id)}
            >
              {ocupado === 'csv-' + c.id ? 'Exportando...' : c.rotulo + ' (CSV)'}
              {c.completo && !planoCompleto ? ' — Completo' : ''}
            </button>
          ))}
          <button type="button" className={botao} disabled={Boolean(ocupado)} onClick={() => void exportarJson()}>
            {ocupado === 'json' ? 'Exportando...' : 'Tudo em JSON'}
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="font-semibold text-gray-800">Importar planilha CSV</h3>
        <label className="block text-sm font-medium text-gray-700">
          O que você quer importar?
          <select
            className="mt-1 w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-base"
            value={tipoImportacao}
            onChange={(e) => { setTipoImportacao(e.target.value as TipoImportacao); setPrevia(null); setResultado(null); setLinhasImportacao(null) }}
          >
            <option value="clientes_veiculos">Clientes e veículos</option>
            <option value="pecas" disabled={!planoCompleto}>Peças e estoque{planoCompleto ? '' : ' (Plano Completo)'}</option>
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={botaoSecundario}
            onClick={() => baixarArquivo(
              tipoImportacao === 'pecas' ? 'modelo-pecas.csv' : 'modelo-clientes-veiculos.csv',
              tipoImportacao === 'pecas' ? MODELO_CSV_PECAS : MODELO_CSV_CLIENTES_VEICULOS,
              'text/csv;charset=utf-8',
            )}
          >
            Baixar modelo CSV
          </button>
          <label className={botao + ' cursor-pointer'}>
            {ocupado === 'previa' ? 'Conferindo arquivo...' : 'Escolher arquivo CSV'}
            <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => void lerArquivo(e)} disabled={Boolean(ocupado)} />
          </label>
        </div>
        <p className="text-xs text-gray-500">
          Até {LIMITE_POR_ARQUIVO} linhas por arquivo. Primeiro mostramos uma prévia com erros e
          duplicados por linha; nada é gravado até você confirmar.
        </p>

        {previa && (
          <div className="space-y-3 rounded-xl border border-gray-200 bg-gray-50 p-3">
            <p className="text-sm text-gray-800">
              Prévia de <strong>{nomeArquivo}</strong>: {previa.resumo.validas ?? 0} linha(s) pronta(s) para importar,{' '}
              {previa.resumo.duplicadas ?? 0} duplicada(s) que serão puladas e {previa.resumo.erros ?? 0} com erro.
            </p>
            {comProblema.length > 0 && (
              <ul className="max-h-48 space-y-1 overflow-auto text-sm text-gray-700">
                {comProblema.slice(0, 100).map((d) => (
                  <li key={d.linha}>Linha {d.linha}: {d.mensagem}</li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={botao} disabled={ocupado === 'importar' || !(previa.resumo.validas > 0)} onClick={() => void confirmarImportacao()}>
                {ocupado === 'importar' ? 'Importando...' : 'Confirmar importação'}
              </button>
              <button type="button" className={botaoSecundario} onClick={() => { setPrevia(null); setLinhasImportacao(null) }}>
                Cancelar
              </button>
            </div>
          </div>
        )}

        {resultado && (
          <div className="space-y-2 rounded-xl border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800">
            <p>
              Importadas: {resultado.resumo.importadas ?? 0} linha(s)
              {resultado.resumo.clientes_criados != null && <> · clientes novos: {resultado.resumo.clientes_criados}</>}
              {resultado.resumo.veiculos_criados != null && <> · veículos novos: {resultado.resumo.veiculos_criados}</>}
              {resultado.resumo.pecas_criadas != null && <> · peças novas: {resultado.resumo.pecas_criadas}</>}
              {' '}· puladas (duplicadas): {resultado.resumo.duplicadas ?? 0} · com erro: {resultado.resumo.erros ?? 0}.
            </p>
            {comProblema.length > 0 && (
              <ul className="max-h-48 space-y-1 overflow-auto text-gray-700">
                {comProblema.slice(0, 100).map((d) => (
                  <li key={d.linha}>Linha {d.linha}: {d.mensagem}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
