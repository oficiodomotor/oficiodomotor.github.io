import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../hooks/useAuth'
import { dataTeste } from '../lib/assinatura'
import './cobranca-cliente.css'

type Plano = { plano: string; preco: number }
type Notificacao = { id: string; tipo: string; titulo: string; mensagem: string; criado_em: string; lida_em: string | null }
type Pagamento = {
  id: string; plano: string; valor: number; status: string; criado_em: string
  confirmado_em: string | null; novo_vencimento: string | null; motivo_rejeicao: string | null
  provedor: string; pix_payload: string | null; pix_encoded_image: string | null; pix_expira_em: string | null
}

const moeda = (valor: number) => Number(valor).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataHora = (valor: string) => new Date(valor).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
const nomePlano = (plano: string) => plano === 'completo' ? 'Completo' : 'Básico'
const QA_OFFICE_ID = 'b5b6363e-ef69-4132-a476-6441b7cf6f98'

export default function CobrancaCliente() {
  const { perfil, recarregarPerfil } = useAuth()
  const oficina = perfil!.oficina
  const oficinaQA = oficina.id === QA_OFFICE_ID
  const [planos, setPlanos] = useState<Plano[]>([])
  const [pagamentos, setPagamentos] = useState<Pagamento[]>([])
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([])
  const [planoEscolhido, setPlanoEscolhido] = useState(oficina.plano === 'completo' ? 'completo' : 'basico')
  const [carregando, setCarregando] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [copiado, setCopiado] = useState(false)

  const carregar = useCallback(async () => {
    setCarregando(true)
    setErro('')
    const [p, h, n] = await Promise.all([
      supabase.from('planos_cobranca').select('plano,preco').order('preco'),
      supabase.from('pagamentos_assinatura').select('id,plano,valor,status,criado_em,confirmado_em,novo_vencimento,motivo_rejeicao,provedor,pix_payload,pix_encoded_image,pix_expira_em').eq('oficina_id', oficina.id).order('criado_em', { ascending: false }),
      supabase.from('notificacoes_cobranca').select('id,tipo,titulo,mensagem,criado_em,lida_em').eq('oficina_id', oficina.id).order('criado_em', { ascending: false }).limit(5),
    ])
    if (p.error || h.error || n.error) {
      setErro('Não foi possível carregar os dados de pagamento. Confira sua conexão e tente atualizar.')
    } else {
      setPlanos((p.data ?? []) as Plano[])
      setPagamentos((h.data ?? []) as Pagamento[])
      setNotificacoes((n.data ?? []) as Notificacao[])
    }
    setCarregando(false)
  }, [oficina.id])

  useEffect(() => { void carregar() }, [carregar])

  async function solicitarAsaas() {
    setOcupado(true); setErro(''); setAviso('')
    const { data, error } = await supabase.functions.invoke('criar-cobranca-pix', { body: { plano: planoEscolhido } })
    setOcupado(false)
    if (error || !data?.success) { setErro(data?.error || error?.message || 'Não foi possível gerar o PIX. Tente novamente.'); return }
    await recarregarPerfil()
    setAviso('QR Code Pix gerado pelo Asaas. Pague pelo QR Code ou copie e cole o código no aplicativo do seu banco.')
    await carregar()
  }

  async function solicitarAsaasQA() {
    setOcupado(true); setErro(''); setAviso('')
    const { data, error } = await supabase.functions.invoke('qa-create-pix-one', { body: {} })
    setOcupado(false)
    if (error || !data?.success) {
      setErro(data?.error || error?.message || 'Não foi possível gerar a cobrança QA.')
      return
    }
    setAviso('Cobrança Pix real de R$ 1,00 criada para o teste QA. Confira os dados antes de qualquer pagamento.')
    await carregar()
  }

  async function copiarPayload(payload: string) {
    try {
      await navigator.clipboard.writeText(payload)
      setCopiado(true); setAviso('Código PIX Copia e Cola copiado.')
      window.setTimeout(() => setCopiado(false), 2500)
    } catch { setErro('Não foi possível copiar automaticamente. Selecione e copie o código PIX.') }
  }

  async function marcarLida(n: Notificacao) {
    if (n.lida_em) return
    const agora = new Date().toISOString()
    const { error } = await supabase.from('notificacoes_cobranca').update({ lida_em: agora }).eq('id', n.id)
    if (!error) setNotificacoes(v => v.map(x => x.id === n.id ? { ...x, lida_em: agora } : x))
  }

  async function cancelar() {
    if (!window.confirm('Deseja programar o encerramento da assinatura? Seu acesso permanece até o fim do período já pago.')) return
    setOcupado(true); setErro(''); setAviso('')
    const { error } = await supabase.rpc('solicitar_cancelamento_assinatura')
    setOcupado(false)
    if (error) setErro(error.message)
    else { setAviso('Cancelamento agendado. Seu acesso permanece até o vencimento.'); await recarregarPerfil(); await carregar() }
  }

  const pendente = pagamentos.find(p => p.provedor === 'asaas' && p.status === 'aguardando_pagamento')

  // O webhook do Asaas confirma o recebimento no servidor; a tela acompanha a atualização.
  useEffect(() => {
    if (!pendente) return
    let ativo = true
    let consultando = false
    const atualizarStatus = async () => {
      if (!ativo || consultando) return
      consultando = true
      const { data, error } = await supabase.from('pagamentos_assinatura')
        .select('id,plano,valor,status,criado_em,confirmado_em,novo_vencimento,motivo_rejeicao,provedor,pix_payload,pix_encoded_image,pix_expira_em')
        .eq('oficina_id', oficina.id).order('criado_em', { ascending: false })
      if (ativo && !error && data) {
        setPagamentos(data as Pagamento[])
        if (data.find(p => p.id === pendente.id)?.status === 'confirmado') await recarregarPerfil()
      }
      consultando = false
    }
    const timer = window.setInterval(() => { void atualizarStatus() }, 5000)
    const aoVoltar = () => { void atualizarStatus() }
    window.addEventListener('focus', aoVoltar)
    return () => { ativo = false; window.clearInterval(timer); window.removeEventListener('focus', aoVoltar) }
  }, [pendente?.id, oficina.id, recarregarPerfil])

  const precoEscolhido = planos.find(p => p.plano === planoEscolhido)?.preco
  const pagamentoConfirmado = pagamentos.find(p => p.status === 'confirmado')
  const statusPagamento = (status: string) => status === 'confirmado' ? 'Pagamento confirmado' : status === 'cancelado' ? 'Cobrança cancelada' : status === 'expirado' ? 'Cobrança expirada' : 'Aguardando pagamento'

  return (
    <section className="cc-shell" aria-labelledby="cc-title">
      <div className="cc-heading">
        <div><span className="cc-eyebrow">ÁREA FINANCEIRA · ASSINATURA</span><h2 id="cc-title">Pagamentos e renovação</h2><p>Gerencie seu plano e acompanhe cada etapa da ativação.</p></div>
        <button type="button" onClick={() => { void recarregarPerfil(); void carregar() }} className="cc-refresh" disabled={carregando}>↻ <span>Atualizar</span></button>
      </div>
      <div className="cc-trust-row"><span><b>✓</b> Pagamento Pix pelo Asaas</span><span><b>✓</b> Confirmação automática</span><span><b>✓</b> Liberação imediata após confirmação</span></div>
      {erro && <p role="alert" className="cc-feedback cc-error">{erro}</p>}
      {aviso && <p role="status" className="cc-feedback cc-success">{aviso}</p>}
      {carregando ? <div className="cc-loading"><span className="cc-spinner" /> Carregando informações de pagamento...</div> : <>
        <div className="cc-current-plan">
          <div className="cc-current-icon" aria-hidden="true">✦</div>
          <div className="cc-current-copy"><span>PLANO ATUAL DA OFICINA</span><strong>{nomePlano(oficina.plano)}</strong><small>{oficina.status_assinatura === 'teste' ? 'Você está no período de teste grátis.' : oficina.status_assinatura === 'ativo' ? 'Sua assinatura está ativa.' : 'Seu acesso está em modo de consulta.'}</small></div>
          {oficina.vencimento_assinatura && <div className="cc-current-date"><span>VENCIMENTO</span><strong>{dataTeste(oficina.vencimento_assinatura)}</strong></div>}
        </div>

        {!pendente && !oficina.cancelamento_agendado && <div className="cc-select-plan">
          <div className="cc-section-heading"><div><span>01 / ESCOLHA</span><h3>Selecione seu plano</h3></div><small>Valores mensais · em reais</small></div>
          <div className="cc-plan-grid">
            {planos.map(p => {
              const completo = p.plano === 'completo'
              const selecionado = planoEscolhido === p.plano
              return <button type="button" key={p.plano} onClick={() => setPlanoEscolhido(p.plano)} aria-pressed={selecionado} className={'cc-plan-card' + (selecionado ? ' is-selected' : '')}>
                {completo && <span className="cc-recommended">MAIS RECURSOS</span>}
                <span className="cc-plan-name">{nomePlano(p.plano)}</span><span className="cc-plan-price">{moeda(Number(p.preco))}<small>/mês</small></span>
                <span className="cc-plan-description">{completo ? 'Gestão completa da rotina e do financeiro da oficina.' : 'Organização essencial dos clientes e serviços.'}</span>
                <span className="cc-plan-features">{completo ? '✓ Estoque  ✓ Lembretes  ✓ Financeiro' : '✓ Clientes  ✓ Motocicletas  ✓ Ordens de serviço'}</span>
                <span className="cc-plan-choice">{selecionado ? '✓ Plano selecionado' : 'Selecionar este plano'}</span>
              </button>
            })}
          </div>
          <div className="cc-order-summary"><div><span>RESUMO DA CONTRATAÇÃO</span><strong>Plano {nomePlano(planoEscolhido)}</strong><small>Pagamento mensal via Asaas · sem cobrança automática</small></div><div className="cc-order-value"><span>VALOR DO CICLO</span><strong>{precoEscolhido === undefined ? '—' : moeda(Number(precoEscolhido))}</strong></div></div>
          <button type="button" disabled={ocupado || !planos.length || precoEscolhido === undefined} onClick={() => void solicitarAsaas()} className="cc-primary-action">{ocupado ? 'Preparando cobrança...' : 'Gerar PIX com QR Code'} <span>→</span></button>
          <p className="cc-no-surprise">Nenhuma cobrança é feita ao selecionar o plano. O QR Code é individual, vale por 3 horas e, após a confirmação do Pix pelo Asaas, seu acesso é liberado imediatamente.</p>
          {oficinaQA && <>
            <button type="button" disabled={ocupado || Boolean(pendente)} onClick={() => void solicitarAsaasQA()} className="cc-primary-action">
              {ocupado ? 'Preparando teste QA...' : 'Gerar cobrança de teste QA — R$ 1,00'} <span>→</span>
            </button>
            <p className="cc-no-surprise">Recurso temporário e restrito à oficina QA. Cria uma cobrança Pix real de R$ 1,00 no Asaas de produção, sem alterar os preços oficiais. Não pague antes de conferir o QR Code e o recebedor.</p>
          </>}
        </div>}

        {pendente && <div className="cc-payment-flow">
          <div className="cc-section-heading"><div><span>02 / PAGAMENTO EM ANDAMENTO</span><h3>Conclua sua ativação</h3></div><span className="cc-status-pill is-pending">{statusPagamento(pendente.status)}</span></div>
          {oficinaQA && Number(pendente.valor) === 1 && <p className="cc-feedback cc-warning"><strong>TESTE QA — COBRANÇA REAL DE R$ 1,00.</strong> Esta cobrança foi criada exclusivamente para validar a integração em produção. Confira o recebedor no banco; não pague se o valor ou o recebedor estiver diferente.</p>}
          <div className="cc-steps"><div className="is-done"><b>1</b><span>QR Code gerado</span></div><div className="is-current"><b>2</b><span>Pagamento Pix</span></div><div><b>3</b><span>Confirmação automática</span></div><div><b>4</b><span>Acesso liberado</span></div></div>
          <div className="cc-payment-summary"><div><span>PLANO</span><strong>{nomePlano(pendente.plano)}</strong></div><div><span>VALOR EXATO</span><strong className="cc-highlight">{moeda(Number(pendente.valor))}</strong></div><div><span>SOLICITADO EM</span><strong>{dataHora(pendente.criado_em)}</strong></div></div>
          {pendente.pix_payload ? <div className="cc-pix-card cc-asaas-pix">
            <div className="cc-pix-top"><span className="cc-pix-symbol">PIX</span><div><strong>QR Code Pix gerado pelo Asaas</strong><small>Escaneie o QR Code ou use o código Copia e Cola.</small></div></div>
            {pendente.pix_encoded_image && <img className="cc-asaas-qr" src={'data:image/png;base64,' + pendente.pix_encoded_image} alt="QR Code PIX para pagamento" />}
            <div className="cc-pix-detail"><span>PIX COPIA E COLA</span><strong className="cc-pix-key">{pendente.pix_payload}</strong></div>
            <button type="button" onClick={() => void copiarPayload(pendente.pix_payload!)} className="cc-copy-button">{copiado ? '✓ Código copiado' : '▣ Copiar código PIX'}</button>
            {pendente.pix_expira_em && <p className="cc-pix-instructions">Este QR Code expira em 3 horas, às {dataHora(pendente.pix_expira_em)}. Se não for pago até lá, a cobrança será encerrada automaticamente e você poderá gerar outra.</p>}
            <div className="cc-auto-release"><span>✓</span><div><strong>Pagou? Seu acesso é liberado imediatamente.</strong><p>Assim que o Asaas confirmar o recebimento do Pix, sua assinatura será ativada automaticamente. Você não precisa enviar comprovante nem aguardar análise. Esta tela atualiza sozinha.</p></div></div>
            <div className="cc-security-note"><b>Pagamento seguro:</b> confira o valor e o nome do recebedor no aplicativo do banco. O QR Code é válido por 3 horas.</div>
          </div> : <p className="cc-feedback cc-error">O QR Code Pix não está disponível. Gere uma nova cobrança pelo Asaas.</p>}
        </div>}

        {oficina.status_assinatura === 'ativo' && oficina.vencimento_assinatura && !oficina.cancelamento_agendado && !pendente && <div className="cc-renewal-row"><div><strong>Renovação da assinatura</strong><p>Seu acesso permanece ativo até o fim do período pago. Você pode solicitar o encerramento da assinatura.</p></div><button type="button" disabled={ocupado} onClick={() => void cancelar()} className="cc-cancel-button">Solicitar encerramento</button></div>}
        {oficina.cancelamento_agendado && <p className="cc-feedback cc-warning">Renovação cancelada. Seu acesso permanece até {dataTeste(oficina.vencimento_assinatura)}.</p>}
        {pagamentos.some(p => p.status === 'expirado') && !pendente && <p className="cc-expired-note">Sua cobrança anterior expirou porque não foi paga dentro do prazo. Você pode gerar um novo QR Code quando quiser.</p>}
        {pagamentoConfirmado && <div className="cc-confirmed"><span>✓</span><div><strong>{oficina.status_assinatura === 'ativo' ? 'Pagamento confirmado! Seu acesso está liberado.' : 'Último pagamento confirmado'}</strong><p>{nomePlano(pagamentoConfirmado.plano)} · {moeda(Number(pagamentoConfirmado.valor))}{pagamentoConfirmado.novo_vencimento ? ' · próximo vencimento ' + dataTeste(pagamentoConfirmado.novo_vencimento) : ''}</p></div></div>}
        {notificacoes.length > 0 && <div className="cc-notifications"><div className="cc-section-heading"><div><span>AVISOS</span><h3>Atualizações da assinatura</h3></div></div>{notificacoes.map(n => <button type="button" key={n.id} onClick={() => void marcarLida(n)} className={'cc-notification' + (n.lida_em ? ' is-read' : '')}><strong>{n.titulo}</strong><p>{n.mensagem}</p><small>{dataHora(n.criado_em)}{n.lida_em ? ' · lida' : ' · toque para marcar como lida'}</small></button>)}</div>}
        <div className="cc-history">
          <div className="cc-section-heading"><div><span>HISTÓRICO</span><h3>Movimentações de pagamento</h3></div><small>{pagamentos.length} registro(s)</small></div>
          {pagamentos.length === 0 ? <p className="cc-empty">Nenhuma cobrança registrada. Quando solicitar uma ativação, ela aparecerá aqui.</p> : pagamentos.map(p => <article key={p.id} className="cc-history-item">
            <div className="cc-history-icon">{p.status === 'confirmado' ? '✓' : p.status === 'cancelado' ? '×' : '◷'}</div>
            <div className="cc-history-main"><strong>{nomePlano(p.plano)} · {moeda(Number(p.valor))}</strong><small>{dataHora(p.criado_em)}</small>{p.novo_vencimento && <small>Vencimento aplicado: {dataTeste(p.novo_vencimento)}</small>}</div>
            <span className={'cc-history-status ' + (p.status === 'confirmado' ? 'is-confirmed' : '')}>{statusPagamento(p.status)}</span>
          </article>)}
        </div>
      </>}
    </section>
  )
}
