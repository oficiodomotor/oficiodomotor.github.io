import { useState } from 'react'
import {
  itensDoVeiculo,
  montarTextoChecklist,
  NIVEIS_COMBUSTIVEL,
  ROTULO_ESTADO,
  ultimoChecklistEntrada,
  type EstadoItemChecklist,
} from '../lib/checklistEntrada'
import { campo } from '../pages/Clientes'

type Props = {
  tipoVeiculo: 'moto' | 'carro' | null | undefined
  /** Observações já carregadas da OS (o checklist vive nelas). */
  observacoes: { texto: string }[]
  /** Quantidade de fotos da OS, quando o plano/papel permite vê-las; null se não. */
  fotosNaOS: number | null
  /** true quando as fotos estão disponíveis nesta tela (dono + Plano Completo). */
  fotosDisponiveis: boolean
  /** Grava o texto como nova observação da OS; retorna mensagem de erro ou ''. */
  onSalvar: (texto: string) => Promise<string>
}

const ESTADOS: EstadoItemChecklist[] = ['ok', 'atencao', 'nao_verificado']

/**
 * Checklist de entrada: registra como o veículo chegou (itens, combustível,
 * avarias) como uma observação datada da OS, junto das fotos já existentes.
 * Cada registro é acrescentado ao histórico, sem editar os anteriores.
 */
export default function ChecklistEntrada({ tipoVeiculo, observacoes, fotosNaOS, fotosDisponiveis, onSalvar }: Props) {
  const itens = itensDoVeiculo(tipoVeiculo)
  const ultimo = ultimoChecklistEntrada(observacoes)
  const [aberto, setAberto] = useState(false)
  const [respostas, setRespostas] = useState<Record<string, EstadoItemChecklist>>({})
  const [combustivel, setCombustivel] = useState<string>(NIVEIS_COMBUSTIVEL[0])
  const [notas, setNotas] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')

  async function salvar() {
    setErro('')
    setAviso('')
    setSalvando(true)
    const texto = montarTextoChecklist({
      respostas,
      combustivel,
      observacoes: notas,
      fotosNaOS,
      registradoEm: new Date().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }),
    }, tipoVeiculo)
    const mensagem = await onSalvar(texto)
    setSalvando(false)
    if (mensagem) return setErro(mensagem)
    setAberto(false)
    setRespostas({})
    setCombustivel(NIVEIS_COMBUSTIVEL[0])
    setNotas('')
    setAviso('Checklist de entrada registrado no histórico do atendimento.')
  }

  return (
    <section className="space-y-3 rounded-xl bg-white p-4 shadow" aria-label="Checklist de entrada">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-gray-800">Checklist de entrada</h2>
        <button
          type="button"
          className="rounded-lg bg-orange-500 px-4 py-2 font-semibold text-white"
          onClick={() => setAberto((valor) => !valor)}
          aria-expanded={aberto}
        >
          {aberto ? 'Fechar' : ultimo ? 'Registrar de novo' : 'Registrar entrada'}
        </button>
      </div>
      <p className="text-sm text-gray-600">
        Registre como o veículo chegou — itens conferidos, combustível e avarias já existentes.
        {fotosDisponiveis
          ? ' Anexe as fotos na seção Fotos abaixo para completar a prova.'
          : ' As fotos do atendimento estão disponíveis no Plano Completo.'}
      </p>
      {aviso && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">{aviso}</p>}
      {erro && <p className="rounded-lg bg-red-100 p-3 text-sm text-red-700" role="alert">{erro}</p>}

      {ultimo && !aberto && (
        <div className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">
          <p className="font-semibold">Último registro{ultimo.registradoEm ? ` — ${ultimo.registradoEm}` : ''}</p>
          <ul className="mt-1 space-y-0.5">
            {ultimo.itens.map((item) => (
              <li key={item.rotulo}>{item.rotulo}: <strong>{item.estado}</strong></li>
            ))}
          </ul>
          {ultimo.observacoes && <p className="mt-1 whitespace-pre-wrap">Observações: {ultimo.observacoes}</p>}
        </div>
      )}

      {aberto && (
        <div className="space-y-3">
          {itens.map((item) => (
            <div key={item.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-gray-700">{item.rotulo}</span>
              <div className="flex gap-1" role="group" aria-label={item.rotulo}>
                {ESTADOS.map((estado) => {
                  const ativo = (respostas[item.id] ?? 'nao_verificado') === estado
                  return (
                    <button
                      key={estado}
                      type="button"
                      aria-pressed={ativo}
                      onClick={() => setRespostas((atuais) => ({ ...atuais, [item.id]: estado }))}
                      className={'rounded-lg px-3 py-1.5 text-sm font-semibold ' + (ativo
                        ? estado === 'ok' ? 'bg-green-600 text-white' : estado === 'atencao' ? 'bg-yellow-500 text-white' : 'bg-gray-500 text-white'
                        : 'bg-gray-100 text-gray-600')}
                    >
                      {ROTULO_ESTADO[estado]}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          <label className="block text-sm text-gray-600">
            Combustível
            <select className={campo} value={combustivel} onChange={(e) => setCombustivel(e.target.value)}>
              {NIVEIS_COMBUSTIVEL.map((nivel) => <option key={nivel} value={nivel}>{nivel}</option>)}
            </select>
          </label>
          <label className="block text-sm text-gray-600">
            Avarias e observações da entrada
            <textarea
              className={campo}
              rows={3}
              maxLength={600}
              placeholder="Ex.: risco no tanque do lado esquerdo, retrovisor trincado..."
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
            />
          </label>
          {fotosNaOS !== null && (
            <p className="text-xs text-gray-500">Fotos na OS neste momento: {fotosNaOS}. O registro anota essa quantidade.</p>
          )}
          <button
            type="button"
            className="w-full rounded-lg bg-orange-500 px-5 py-3 font-semibold text-white disabled:opacity-50"
            disabled={salvando}
            onClick={() => void salvar()}
          >
            {salvando ? 'Registrando...' : 'Salvar checklist de entrada'}
          </button>
        </div>
      )}
    </section>
  )
}
