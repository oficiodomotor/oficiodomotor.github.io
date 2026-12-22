import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { temAcessoCompleto } from '../lib/assinatura'
import { Capacitor } from '@capacitor/core'
import { Camera } from '@capacitor/camera'
import { App as CapacitorApp } from '@capacitor/app'
import { consumirResultadoCamera, observarResultadoCamera, registrarConclusaoCamera, type ResultadoFotoCamera } from '../lib/cameraRestaurada'
import { Link, useLocation, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { formatarMoeda, formatarPlaca, formatarTelefone, lerNumero, lerNumeroEstrito, mensagemErro } from '../lib/formatos'
import { COR, ROTULO, STATUS, type StatusOS } from '../lib/status'
import { botao, campo } from './Clientes'
import { reduzirImagem } from '../lib/imagem'
import { linkWhatsApp, msgOrcamento, msgPronta } from '../lib/whatsapp'
import { useAuth } from '../hooks/useAuth'
import { hojeISO, somarDias } from '../lib/lembretes'
import { urlSite } from '../lib/urlSite'
import { aplicavelAoVeiculo, nomeVeiculo, type TipoAtendimento, type TipoVeiculo } from '../lib/veiculos'
import { imprimirReciboOS } from '../lib/reciboOS'
import NfseOS from '../components/NfseOS'
import NfeOS from '../components/NfeOS'
import ChecklistEntrada from '../components/ChecklistEntrada'

type OS = {
  id: string
  numero: number
  status: StatusOS
  valor_total?: number
  defeito_relatado: string | null
  km_entrada: number | null
  criado_em: string
  cliente_id: string
  oficina_id: string
  // O token do link público não é guardado nem devolvido pelo servidor
  // (só o hash); ele existe apenas em memória ao ser gerado.
  token_publico_expira_em?: string
  moto_id: string
  mecanico_id: string | null
  clientes: { nome: string; telefone: string | null } | null
  motos: { placa: string; marca: string | null; modelo: string | null; tipo_veiculo: TipoVeiculo } | null
}
type Item = { id: string; tipo: 'servico' | 'peca'; descricao: string; quantidade: number; valor_unitario?: number; peca_id?: string | null }
type Cat = { id: string; nome: string; preco: number; tipo_veiculo: TipoAtendimento }
type Foto = { id: string; path: string; url: string; temporaria?: boolean }
type FotoPendente = { id: string; path: string }

async function lerBlobDaCamera(foto: ResultadoFotoCamera): Promise<Blob> {
  const dadosUrl = 'dataUrl' in foto ? foto.dataUrl : undefined
  if (dadosUrl) {
    const resposta = await fetch(dadosUrl)
    const blob = await resposta.blob()
    if (blob.size) return blob
  }

  const base64 = 'base64String' in foto ? foto.base64String : undefined
  if (base64) {
    const resposta = await fetch(`data:image/jpeg;base64,${base64}`)
    const blob = await resposta.blob()
    if (blob.size) return blob
  }

  const caminhos = [...new Set([
    foto.webPath,
    'path' in foto ? foto.path : undefined,
    'uri' in foto ? foto.uri : undefined,
  ].filter((caminho): caminho is string => Boolean(caminho)))]

  let ultimoErro: unknown
  for (const caminho of caminhos) {
    const url = /^(file|content):\/\//i.test(caminho)
      ? Capacitor.convertFileSrc(caminho)
      : caminho
    try {
      const resposta = await fetch(url)
      if (!resposta.ok) throw new Error(`Falha ao ler arquivo da câmera (HTTP ${resposta.status}).`)
      const blob = await resposta.blob()
      if (blob.size) return blob
    } catch (erro) {
      ultimoErro = erro
    }
  }

  if (ultimoErro instanceof Error) throw ultimoErro
  throw new Error('A câmera retornou a captura, mas não disponibilizou um arquivo de imagem legível.')
}

function chaveFotosPendentes(osId: string) {
  return `oficio:fotos:pendentes:${osId}`
}

function lerFotosPendentes(osId: string): FotoPendente[] {
  try {
    const valor = localStorage.getItem(chaveFotosPendentes(osId))
    const lista = valor ? JSON.parse(valor) : []
    if (!Array.isArray(lista)) return []
    return lista.filter((foto): foto is FotoPendente =>
      Boolean(foto && typeof foto.id === 'string' && typeof foto.path === 'string' && foto.path),
    )
  } catch {
    return []
  }
}

function guardarFotoPendente(osId: string, foto: FotoPendente) {
  try {
    const atuais = lerFotosPendentes(osId).filter((item) => item.id !== foto.id)
    localStorage.setItem(chaveFotosPendentes(osId), JSON.stringify([...atuais, foto]))
  } catch {
    // A prévia em memória continua disponível mesmo se o armazenamento local estiver cheio.
  }
}

function removerFotoPendente(osId: string, fotoId: string) {
  const restantes = lerFotosPendentes(osId).filter((foto) => foto.id !== fotoId)
  if (restantes.length) localStorage.setItem(chaveFotosPendentes(osId), JSON.stringify(restantes))
  else localStorage.removeItem(chaveFotosPendentes(osId))
}

function ehFotoPendente(osId: string, fotoId: string) {
  return lerFotosPendentes(osId).some((foto) => foto.id === fotoId)
}

const vazio = { tipo: 'servico' as 'servico' | 'peca', catId: '', descricao: '', qtd: '1', valor: '' }

export default function OSDetalhe() {
  const { perfil, session } = useAuth()
  const funcionario = perfil?.papel === 'funcionario'
  const location = useLocation()
  const avisoNavegacao = (location.state as { aviso?: string } | null)?.aviso ?? ''
  const completo = temAcessoCompleto(perfil?.oficina)
  const { id } = useParams()
  const [os, setOs] = useState<OS | null>(null)
  const [itens, setItens] = useState<Item[]>([])
  const [servicos, setServicos] = useState<Cat[]>([])
  const [pecas, setPecas] = useState<Cat[]>([])
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [aberto, setAberto] = useState(false)
  const [editId, setEditId] = useState<string | null>(null)
  const [f, setF] = useState(vazio)
  const [salvando, setSalvando] = useState(false)
  const [fotos, setFotos] = useState<Foto[]>([])
  const [enviandoFoto, setEnviandoFoto] = useState(false)
  const [avisoFoto, setAvisoFoto] = useState('')
  const [cameraAberta, setCameraAberta] = useState(false)
  const [abrindoCamera, setAbrindoCamera] = useState(false)
  const [cameraPronta, setCameraPronta] = useState(false)
  const [capturandoCamera, setCapturandoCamera] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [renovandoLink, setRenovandoLink] = useState(false)
  const [tokenLinkAtual, setTokenLinkAtual] = useState<string | null>(null)
  const [revisaoRetornoApp, setRevisaoRetornoApp] = useState(0)
  const [funcionarios, setFuncionarios] = useState<{ id: string; nome: string }[]>([])
  const [historicoAtribuicao, setHistoricoAtribuicao] = useState<{ id: string; funcionario_id: string | null; criado_em: string }[]>([])
  const [observacoes, setObservacoes] = useState<{ id: string; texto: string; autor_id: string; criado_em: string }[]>([])
  const [novaObservacao, setNovaObservacao] = useState('')
  const [salvandoObservacao, setSalvandoObservacao] = useState(false)
  const galeriaFotosRef = useRef<HTMLDivElement>(null)
  const videoCameraRef = useRef<HTMLVideoElement>(null)
  const streamCameraRef = useRef<MediaStream | null>(null)
  const versaoFotosRef = useRef(0)
  const urlsFotosLocaisRef = useRef(new Set<string>())
  const fotosComUrlRenovadaRef = useRef(new Set<string>())

  useEffect(() => () => {
    urlsFotosLocaisRef.current.forEach((url) => URL.revokeObjectURL(url))
    urlsFotosLocaisRef.current.clear()
    streamCameraRef.current?.getTracks().forEach((track) => track.stop())
    streamCameraRef.current = null
  }, [])

  useEffect(() => {
    if (!cameraAberta || !streamCameraRef.current || !videoCameraRef.current) return
    const video = videoCameraRef.current
    video.srcObject = streamCameraRef.current
    void video.play().catch(() => setErro('Não foi possível iniciar a visualização da câmera.'))
  }, [cameraAberta])

  useEffect(() => {
    if (!avisoFoto || carregando) return
    const quadro = window.requestAnimationFrame(() => {
      galeriaFotosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    })
    return () => window.cancelAnimationFrame(quadro)
  }, [avisoFoto, carregando])

  // Após a câmera Android, reabre a tela já na galeria para refletir
  // imediatamente a foto que acabou de ser confirmada no servidor.
  useEffect(() => {
    if (carregando || !id) return
    try {
      if (sessionStorage.getItem('oficio:camera:retornar-galeria') !== id) return
      sessionStorage.removeItem('oficio:camera:retornar-galeria')
      const quadro = window.requestAnimationFrame(() => {
        galeriaFotosRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      })
      return () => window.cancelAnimationFrame(quadro)
    } catch {
      // A restauração da posição não deve impedir a abertura do atendimento.
    }
  }, [carregando, id])

  useEffect(() => {
    if (!id || !completo || funcionario) return
    const pendentes = lerFotosPendentes(id)
    if (!pendentes.length) return

    let ativo = true
    const restaurarFotosSalvas = async () => {
      try {
        const restauradas = await Promise.all(pendentes.map(async (foto) => {
          const { data, error } = await supabase.storage.from('os-fotos').createSignedUrl(foto.path, 3600)
          return !error && data?.signedUrl
            ? { id: foto.id, path: foto.path, url: data.signedUrl }
            : null
        }))
        if (!ativo) return
        const validas = restauradas.filter((foto): foto is Foto => Boolean(foto))
        if (!validas.length) return

        // Invalida uma leitura da galeria que tenha começado antes da restauração.
        versaoFotosRef.current += 1
        setFotos((atuais) => [
          ...atuais.filter((foto) => !validas.some((restaurada) => restaurada.id === foto.id)),
          ...validas,
        ])
        setAvisoFoto('Foto salva no atendimento.')
      } catch {
        if (ativo) setErro('A foto já foi salva, mas o aplicativo não conseguiu abrir a imagem. Tente novamente.')
      }
    }

    void restaurarFotosSalvas()
    return () => { ativo = false }
  }, [id, completo, funcionario])

  const carregarFotos = useCallback(async () => {
    if (!id || !completo || funcionario) {
      setFotos([])
      return
    }

    const versaoConsulta = versaoFotosRef.current
    const { data, error } = await supabase
      .from('os_fotos')
      .select('id, path')
      .eq('os_id', id)
      .order('criado_em')

    // Uma consulta iniciada antes/durante uma captura não pode apagar
    // a foto recém-adicionada ao estado local.
    if (versaoConsulta !== versaoFotosRef.current) return

    if (error) {
      setErro((anterior) => anterior || mensagemErro(error))
      return
    }

    if (!data?.length) {
      setFotos((atuais) => atuais.filter((foto) =>
        foto.temporaria || ehFotoPendente(id, foto.id),
      ))
      return
    }

    const { data: assinadas, error: erroAssinadas } = await supabase.storage
      .from('os-fotos')
      .createSignedUrls(data.map((foto) => foto.path), 300)

    if (erroAssinadas) {
      setErro((anterior) => anterior || mensagemErro(erroAssinadas))
      return
    }

    if (versaoConsulta !== versaoFotosRef.current) return
    const urls = new Map((assinadas ?? []).map((foto) => [foto.path, foto.signedUrl]))
    const carregadas = data.map((foto) => ({ ...foto, url: urls.get(foto.path) ?? '' })).filter((foto) => foto.url)

    // Se a página foi recriada pelo Chrome durante a captura, mantém o marcador
    // até a consulta confirmar que a galeria recebeu uma foto nova.
    try {
      const chaveRetornoWeb = 'oficio:camera:web-retorno'
      const salvo = localStorage.getItem(chaveRetornoWeb)
      if (salvo) {
        const retorno = JSON.parse(salvo) as {
          osId?: string
          iniciadoEm?: number
          quantidadeAnterior?: number
        }
        const marcadorValido = retorno.osId === id
          && typeof retorno.iniciadoEm === 'number'
          && Date.now() - retorno.iniciadoEm <= 180_000
        const quantidadeAnterior = Number(retorno.quantidadeAnterior ?? 0)
        if (!marcadorValido) {
          localStorage.removeItem(chaveRetornoWeb)
        } else if (carregadas.length > quantidadeAnterior) {
          localStorage.removeItem(chaveRetornoWeb)
          setAvisoFoto('Foto salva no atendimento.')
        }
      }
    } catch {
      localStorage.removeItem('oficio:camera:web-retorno')
    }

    // Só remove a cópia local depois que o servidor confirmar o registro.
    const idsConfirmados = new Set(data.map((foto) => foto.id))
    lerFotosPendentes(id).filter((foto) => idsConfirmados.has(foto.id))
      .forEach((foto) => removerFotoPendente(id, foto.id))

    setFotos((atuais) => {
      const idsCarregados = new Set(carregadas.map((foto) => foto.id))
      const preservadas = atuais.filter((foto) =>
        (foto.temporaria || ehFotoPendente(id, foto.id)) && !idsCarregados.has(foto.id),
      )
      return [...carregadas, ...preservadas]
    })
  }, [id, completo, funcionario])

  // A câmera pode abrir outro aplicativo tanto no APK quanto no Chrome.
  // No navegador, o retorno costuma chegar por blur/focus, pagehide/pageshow
  // e visibilitychange; no APK também chega pelo evento nativo do Capacitor.
  useEffect(() => {
    if (!id) return

    let ativo = true
    let removerListener: (() => void) | null = null
    let saiuDaTela = document.visibilityState === 'hidden'

    const marcarSaida = () => {
      saiuDaTela = true
    }
    const revisarGaleria = (forcar = false) => {
      if (document.visibilityState === 'hidden') {
        saiuDaTela = true
        return
      }
      if (!saiuDaTela && !forcar) return
      saiuDaTela = false
      setRevisaoRetornoApp((versao) => versao + 1)
    }

    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) revisarGaleria(true)
        else marcarSaida()
      }).then((listener) => {
        if (!ativo) void listener.remove()
        else removerListener = () => { void listener.remove() }
      }).catch(() => {})
    }

    const aoRetomar = () => revisarGaleria()
    const aoMudarVisibilidade = () => {
      if (document.visibilityState === 'hidden') marcarSaida()
      else revisarGaleria()
    }

    window.addEventListener('blur', marcarSaida)
    window.addEventListener('pagehide', marcarSaida)
    window.addEventListener('focus', aoRetomar)
    window.addEventListener('pageshow', aoRetomar)
    document.addEventListener('visibilitychange', aoMudarVisibilidade)

    return () => {
      ativo = false
      removerListener?.()
      window.removeEventListener('blur', marcarSaida)
      window.removeEventListener('pagehide', marcarSaida)
      window.removeEventListener('focus', aoRetomar)
      window.removeEventListener('pageshow', aoRetomar)
      document.removeEventListener('visibilitychange', aoMudarVisibilidade)
    }
  }, [id])

  // O Chrome pode recriar a página ao voltar da câmera externa.
  // Este marcador persistente permite repetir a consulta mesmo após um reload.
  useEffect(() => {
    if (!id) return
    const chaveRetornoWeb = 'oficio:camera:web-retorno'
    try {
      const salvo = localStorage.getItem(chaveRetornoWeb)
      if (!salvo) return
      const retorno = JSON.parse(salvo) as {
        osId?: string
        iniciadoEm?: number
        quantidadeAnterior?: number
      }
      const valido = retorno.osId === id
        && typeof retorno.iniciadoEm === 'number'
        && Date.now() - retorno.iniciadoEm <= 180_000
      if (!valido) {
        localStorage.removeItem(chaveRetornoWeb)
        return
      }
      setRevisaoRetornoApp((versao) => versao + 1)
    } catch {
      localStorage.removeItem(chaveRetornoWeb)
    }
  }, [id])

  // Depois que o app/navegador volta da câmera, atualiza várias vezes para
  // cobrir o tempo do seletor, da leitura do arquivo e do envio ao servidor.
  useEffect(() => {
    if (!revisaoRetornoApp || !id || enviandoFoto) return

    let ativo = true
    const timers = [0, 700, 1800, 3500, 6000].map((atraso) => window.setTimeout(() => {
      if (!ativo || enviandoFoto) return
      versaoFotosRef.current += 1
      void carregarFotos()
    }, atraso))

    return () => {
      ativo = false
      timers.forEach((timer) => window.clearTimeout(timer))
    }
  }, [revisaoRetornoApp, id, enviandoFoto, carregarFotos])

  const carregar = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([
        supabase
          .from('ordens_servico')
          .select(funcionario
            ? 'id, numero, status, defeito_relatado, km_entrada, criado_em, cliente_id, moto_id, mecanico_id, oficina_id, clientes!ordens_servico_cliente_id_fkey(nome, telefone), motos!ordens_servico_moto_id_fkey(placa, marca, modelo, tipo_veiculo)'
            : 'id, numero, status, valor_total, defeito_relatado, km_entrada, criado_em, cliente_id, moto_id, mecanico_id, oficina_id, token_publico_expira_em, clientes!ordens_servico_cliente_id_fkey(nome, telefone), motos!ordens_servico_moto_id_fkey(placa, marca, modelo, tipo_veiculo)')
          .eq('id', id)
          .single(),
        (funcionario
          ? supabase.from('os_itens').select('id, tipo, descricao, quantidade')
          : supabase.from('os_itens').select('id, tipo, descricao, quantidade, valor_unitario, peca_id'))
          .eq('os_id', id)
          .order('criado_em'),
      ])

      if (a.error) {
        setOs(null)
        setErro(mensagemErro(a.error))
      } else {
        setOs(a.data as unknown as OS)
      }

      if (b.error) {
        setItens([])
        setErro((anterior) => anterior || mensagemErro(b.error))
      } else {
        setItens((b.data ?? []) as Item[])
      }

      const notas = await supabase.from('os_observacoes').select('id,texto,autor_id,criado_em').eq('os_id', id).order('criado_em')
      if (!notas.error) setObservacoes(notas.data ?? [])
      if (!funcionario) {
        const historico = await supabase.from('os_historico_atribuicao').select('id,funcionario_id,criado_em').eq('os_id', id).order('criado_em', { ascending: false }).limit(10)
        if (!historico.error) setHistoricoAtribuicao(historico.data ?? [])
      }

      await carregarFotos()
    } catch {
      setErro((anterior) => anterior || 'Não foi possível abrir este atendimento. Confira sua conexão e tente novamente.')
    } finally {
      setCarregando(false)
    }
  }, [id, completo, funcionario, carregarFotos])

  useEffect(() => {
    carregar()
    if (!funcionario) supabase.from('servicos_catalogo').select('id, nome, valor_padrao, tipo_veiculo').order('nome').then(({ data, error }) => {
      if (error) setErro((anterior) => anterior || mensagemErro(error))
      else setServicos((data ?? []).map((s) => ({ id: s.id, nome: s.nome, preco: Number(s.valor_padrao), tipo_veiculo: s.tipo_veiculo as TipoAtendimento })))
    })
    if (completo && !funcionario) {
      supabase.from('pecas').select('id, nome, preco_venda, tipo_veiculo').order('nome').then(({ data, error }) => {
        if (error) setErro((anterior) => anterior || mensagemErro(error))
        else setPecas((data ?? []).map((p) => ({ id: p.id, nome: p.nome, preco: Number(p.preco_venda), tipo_veiculo: p.tipo_veiculo as TipoAtendimento })))
      })
    } else {
      setPecas([])
    }
    if (perfil?.papel === 'dono') {
      supabase.from('usuarios').select('id,nome').eq('oficina_id', perfil.oficina.id).eq('papel', 'funcionario').order('nome')
        .then(({ data }) => setFuncionarios(data ?? []))
    }
  }, [carregar, completo, funcionario, perfil?.papel, perfil?.oficina.id])

  async function mudarStatus(status: StatusOS) {
    if (!os || status === os.status) return
    setErro('')
    const resultado = funcionario
      ? await supabase.rpc('funcionario_atualizar_status_os', { p_os: os.id, p_status: status })
      : await supabase.from('ordens_servico').update({ status }).eq('id', os.id)
    if (resultado.error) return setErro(mensagemErro(resultado.error))
    if (!funcionario && completo && status === 'entregue' && window.confirm('Criar lembrete de retorno (troca de óleo em 90 dias ou +1.500 km)? Você pode editar depois em Lembretes.')) {
      const r = await supabase.from('lembretes').insert({
        moto_id: os.moto_id,
        tipo: 'oleo',
        data_prevista: somarDias(hojeISO(), 90),
        km_previsto: os.km_entrada ? os.km_entrada + 1500 : null,
      })
      if (r.error) setErro(mensagemErro(r.error))
    }
    carregar()
  }

  async function atribuirFuncionario(funcionarioId: string) {
    if (!os) return
    const { error } = await supabase.rpc('atribuir_funcionario_os', {
      p_os: os.id, p_funcionario: funcionarioId || null,
    })
    if (error) setErro(mensagemErro(error))
    else carregar()
  }

  async function salvarObservacao(e: FormEvent) {
    e.preventDefault()
    if (!os || !session?.user.id || !novaObservacao.trim()) return
    setSalvandoObservacao(true)
    const { error } = await supabase.from('os_observacoes').insert({
      oficina_id: os.oficina_id, os_id: os.id, autor_id: session.user.id, texto: novaObservacao.trim(),
    })
    setSalvandoObservacao(false)
    if (error) return setErro(mensagemErro(error))
    setNovaObservacao('')
    carregar()
  }

  // Checklist de entrada: mesmo registro das observações (sem schema novo),
  // acrescentado ao histórico da OS. Fotos seguem no fluxo existente abaixo.
  async function salvarChecklistEntrada(texto: string): Promise<string> {
    if (!os || !session?.user.id) return 'Sessão expirada. Entre novamente para registrar o checklist.'
    const { error } = await supabase.from('os_observacoes').insert({
      oficina_id: os.oficina_id, os_id: os.id, autor_id: session.user.id, texto,
    })
    if (error) return mensagemErro(error)
    carregar()
    return ''
  }

  function escolherCatalogo(catId: string) {
    const cat = (f.tipo === 'servico' ? servicos : pecas).find((c) => c.id === catId)
    if (!cat) return setF({ ...f, catId: '', descricao: '', valor: '' })
    setF({ ...f, catId, descricao: cat.nome, valor: String(cat.preco).replace('.', ',') })
  }

  function fechar() {
    setAberto(false)
    setEditId(null)
    setF(vazio)
  }
  function editar(i: Item) {
    setEditId(i.id)
    setF({ tipo: i.tipo, catId: i.peca_id ?? '', descricao: i.descricao, qtd: String(i.quantidade), valor: String(i.valor_unitario).replace('.', ',') })
    setAberto(true)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function salvarItem(e: FormEvent) {
    e.preventDefault()
    if (!os) return
    setErro('')
    setSalvando(true)
    const quantidade = lerNumeroEstrito(f.qtd)
    const valorUnitario = lerNumeroEstrito(f.valor)
    if (!f.descricao.trim()) {
      setSalvando(false)
      return setErro('Informe a descrição do item.')
    }
    if (quantidade === null || !Number.isSafeInteger(quantidade) || quantidade < 1) {
      setSalvando(false)
      return setErro('A quantidade deve ser um número inteiro maior que zero.')
    }
    if (valorUnitario === null || valorUnitario < 0) {
      setSalvando(false)
      return setErro('Informe um valor unitário válido e igual ou maior que zero.')
    }
    const dados = {
      tipo: f.tipo,
      descricao: f.descricao.trim(),
      quantidade,
      valor_unitario: valorUnitario,
      peca_id: f.tipo === 'peca' && f.catId ? f.catId : null,
    }
    const { error } = editId
      ? await supabase.from('os_itens').update(dados).eq('id', editId)
      : await supabase.from('os_itens').insert({ ...dados, os_id: os.id })
    setSalvando(false)
    if (error) return setErro(mensagemErro(error))
    fechar()
    carregar()
  }

  async function removerItem(i: Item) {
    if (!window.confirm(`Remover "${i.descricao}"?`)) return
    const { error } = await supabase.from('os_itens').delete().eq('id', i.id)
    if (error) setErro(mensagemErro(error))
    else carregar()
  }

  async function enviarFotos(
    lista: FileList | File[] | null,
    imagemJaReduzida = false,
    recarregarAposSalvar = false,
  ) {
    if (!os || !lista?.length) return
    setErro('')
    setAvisoFoto('')
    setEnviandoFoto(true)
    // Invalida leituras da galeria que começaram antes da captura.
    versaoFotosRef.current += 1
    let enviadas = 0

    try {
      for (const arq of Array.from(lista)) {
        const idTemporario = `temporaria-${crypto.randomUUID()}`
        let urlLocal: string | null = null
        let caminhoEnviado: string | null = null
        let registroSalvo = false

        try {
          if (!arq.type.startsWith('image/')) throw new Error('Selecione somente arquivos de imagem.')
          if (arq.size > 15 * 1024 * 1024) throw new Error('A foto deve ter no máximo 15 MB.')

          // Mostra a foto imediatamente, sem esperar rede ou assinatura do Storage.
          urlLocal = URL.createObjectURL(arq)
          urlsFotosLocaisRef.current.add(urlLocal)
          setFotos((atuais) => [
            ...atuais,
            { id: idTemporario, path: '', url: urlLocal!, temporaria: true },
          ])

          let blob: Blob
          if (imagemJaReduzida) {
            // A câmera interna já gera JPEG limitado a 1600 px; não criar
            // outro bitmap/canvas no Android, reduzindo o pico de memória.
            blob = arq
          } else {
            try {
              blob = await reduzirImagem(arq)
            } catch {
              // Alguns aparelhos/formatos não permitem createImageBitmap;
              // nesse caso, envia o arquivo original em vez de descartar a foto.
              blob = arq
            }
          }

          const contentType = blob.type || arq.type || 'image/jpeg'
          const extensao = contentType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'jpg'
          const path = `${os.oficina_id}/${os.id}/${crypto.randomUUID()}.${extensao}`
          const up = await supabase.storage.from('os-fotos').upload(path, blob, { contentType })
          if (up.error) throw up.error
          caminhoEnviado = path

          const ins = await supabase
            .from('os_fotos')
            .insert({ os_id: os.id, path })
            .select('id, path')
            .single()
          if (ins.error) throw ins.error

          registroSalvo = true
          enviadas += 1
          guardarFotoPendente(os.id, { id: ins.data.id, path: ins.data.path })
          // Invalida também consultas iniciadas enquanto o arquivo era enviado.
          versaoFotosRef.current += 1

          const { data: urlFoto, error: erroUrlFoto } = await supabase.storage
            .from('os-fotos')
            .createSignedUrl(path, 3600)

          if (erroUrlFoto || !urlFoto?.signedUrl) {
            // O arquivo e o registro já existem. Não os apaga por uma falha
            // temporária ao assinar a URL: mantém a prévia local visível.
            setFotos((atuais) => [
              ...atuais.filter((foto) => foto.id !== idTemporario),
              { id: ins.data.id, path: ins.data.path, url: urlLocal!, temporaria: false },
            ])
            setErro('A foto foi salva no atendimento, mas não foi possível gerar o link de visualização. A prévia continua exibida nesta tela.')
            urlLocal = null
          } else {
            setFotos((atuais) => [
              ...atuais.filter((foto) => foto.id !== idTemporario && foto.id !== ins.data.id),
              { id: ins.data.id, path: ins.data.path, url: urlFoto.signedUrl },
            ])
            URL.revokeObjectURL(urlLocal)
            urlsFotosLocaisRef.current.delete(urlLocal)
            urlLocal = null
          }
        } catch (e) {
          const erroOriginal = mensagemErro(e as { message: string })
          let detalhe = erroOriginal

          // Só remove o arquivo se o registro não chegou a ser gravado.
          // Depois do INSERT bem-sucedido, preservar a foto é mais importante
          // que limpar um eventual erro posterior de visualização.
          if (caminhoEnviado && !registroSalvo) {
            const limpeza = await supabase.storage.from('os-fotos').remove([caminhoEnviado])
            if (limpeza.error) detalhe += ' O arquivo ficou no armazenamento e precisa de limpeza manual.'
          }

          if (registroSalvo && caminhoEnviado && urlLocal) {
            const idSalvo = lerFotosPendentes(os.id).find((foto) => foto.path === caminhoEnviado)?.id
            if (idSalvo) {
              setFotos((atuais) => [
                ...atuais.filter((foto) => foto.id !== idTemporario && foto.id !== idSalvo),
                { id: idSalvo, path: caminhoEnviado!, url: urlLocal!, temporaria: false },
              ])
              urlLocal = null
            }
          }
          setFotos((atuais) => atuais.filter((foto) => foto.id !== idTemporario))
          if (urlLocal) {
            URL.revokeObjectURL(urlLocal)
            urlsFotosLocaisRef.current.delete(urlLocal)
          }
          setErro(detalhe)
        }
      }

      if (enviadas > 0) {
        await carregarFotos()
        setAvisoFoto(enviadas === 1 ? 'Foto salva no atendimento.' : `${enviadas} fotos salvas no atendimento.`)
        if (recarregarAposSalvar) {
          try {
            sessionStorage.setItem('oficio:camera:retornar-galeria', os.id)
            // Dá tempo ao React de concluir a atualização antes do reload.
            window.setTimeout(() => window.location.reload(), 350)
          } catch {
            // A foto já está salva; a galeria continua atualizada em memória.
          }
        }
      }
    } finally {
      // Qualquer consulta iniciada durante o envio fica impedida de sobrescrever
      // o estado atualizado pela captura.
      versaoFotosRef.current += 1
      setEnviandoFoto(false)
    }
  }
  async function abrirCameraInterna() {
    // No aplicativo instalado, usa a câmera nativa do sistema operacional.
    // No navegador, a captura é feita pelo seletor nativo de arquivos (input capture).
    if (enviandoFoto || abrindoCamera) return
    await tirarFoto()
  }

  function fecharCameraInterna() {
    streamCameraRef.current?.getTracks().forEach((track) => track.stop())
    streamCameraRef.current = null
    if (videoCameraRef.current) videoCameraRef.current.srcObject = null
    setCameraAberta(false)
    setCameraPronta(false)
  }

  async function capturarFotoInterna() {
    const video = videoCameraRef.current
    if (!cameraAberta || !video || !video.videoWidth || !video.videoHeight || capturandoCamera) {
      setErro('Aguarde a imagem da câmera aparecer antes de capturar.')
      return
    }

    setCapturandoCamera(true)
    setErro('')
    try {
      const escala = Math.min(1, 1600 / Math.max(video.videoWidth, video.videoHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(video.videoWidth * escala))
      canvas.height = Math.max(1, Math.round(video.videoHeight * escala))
      const contexto = canvas.getContext('2d')
      if (!contexto) throw new Error('Não foi possível preparar a imagem da câmera.')
      contexto.drawImage(video, 0, 0, canvas.width, canvas.height)

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((imagem) => {
          if (imagem?.size) resolve(imagem)
          else reject(new Error('A câmera não gerou uma imagem válida.'))
        }, 'image/jpeg', 0.9)
      })

      fecharCameraInterna()
      const arquivo = new File([blob], `camera-${Date.now()}.jpg`, { type: 'image/jpeg' })
      // O JPEG já foi dimensionado no canvas da câmera; evita nova decodificação.
      await enviarFotos([arquivo], true)
    } catch (erroCaptura) {
      const detalhe = erroCaptura instanceof Error ? erroCaptura.message : 'Erro ao capturar a imagem.'
      setErro(`Não foi possível tirar a foto: ${detalhe}`)
    } finally {
      setCapturandoCamera(false)
    }
  }

  async function tirarFoto() {
    if (!os || enviandoFoto || abrindoCamera) return
    setErro('')
    setAvisoFoto('')
    // O estado de processamento só começa depois que a câmera devolver a captura.
    setAbrindoCamera(true)
    try {
      localStorage.setItem('oficio:camera:os-id', os.id)
      localStorage.setItem('oficio:camera:started-at', String(Date.now()))
      const resultado = await Camera.takePhoto({
        quality: 90,
        targetWidth: 1600,
        targetHeight: 1600,
        editable: 'no',
      })
      setAbrindoCamera(false)
      setEnviandoFoto(true)
      const blob = await lerBlobDaCamera(resultado)
      const arquivo = new File([blob], `camera-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' })
      await enviarFotos([arquivo], false, true)
    } catch (e) {
      setAbrindoCamera(false)
      setEnviandoFoto(false)
      const detalhe = e instanceof Error ? e.message : 'Erro desconhecido ao acessar a câmera.'
      if (!/cancel|cancelado/i.test(detalhe)) setErro(`Não foi possível tirar a foto: ${detalhe}`)
    } finally {
      setAbrindoCamera(false)
      registrarConclusaoCamera()
      localStorage.removeItem('oficio:camera:os-id')
      localStorage.removeItem('oficio:camera:started-at')
      setRevisaoRetornoApp((versao) => versao + 1)
    }
  }

  // Processa o resultado recuperado pelo Capacitor após o Android recriar o aplicativo.
  useEffect(() => {
    if (!os?.id) return

    const processarResultadoRestaurado = async () => {
      if (localStorage.getItem('oficio:camera:os-id') !== os.id) return
      const pendente = consumirResultadoCamera()
      if (!pendente) return

      if (pendente.erro) {
        registrarConclusaoCamera()
        localStorage.removeItem('oficio:camera:os-id')
        localStorage.removeItem('oficio:camera:started-at')
        setErro(`Não foi possível recuperar a foto: ${pendente.erro}`)
        return
      }

      try {
        if (!pendente.foto) throw new Error('A câmera não retornou os dados da foto.')
        setEnviandoFoto(true)
        const blob = await lerBlobDaCamera(pendente.foto)
        const arquivo = new File([blob], `camera-${Date.now()}.jpg`, { type: blob.type || 'image/jpeg' })
        await enviarFotos([arquivo], false, true)
      } catch (e) {
        setEnviandoFoto(false)
        const detalhe = e instanceof Error ? e.message : 'Erro desconhecido ao recuperar a foto.'
        setErro(`Não foi possível processar a foto: ${detalhe}`)
      } finally {
        registrarConclusaoCamera()
        localStorage.removeItem('oficio:camera:os-id')
        localStorage.removeItem('oficio:camera:started-at')
        setRevisaoRetornoApp((versao) => versao + 1)
      }
    }

    const cancelar = observarResultadoCamera(() => { void processarResultadoRestaurado() })
    void processarResultadoRestaurado()
    return cancelar
  }, [os?.id])

  async function renovarUrlFoto(fo: Foto) {
    if (!fo.path || fo.temporaria || fotosComUrlRenovadaRef.current.has(fo.id)) return
    fotosComUrlRenovadaRef.current.add(fo.id)
    const { data, error } = await supabase.storage.from('os-fotos').createSignedUrl(fo.path, 3600)
    if (error || !data?.signedUrl) {
      setErro('A foto está salva, mas o celular não conseguiu abrir a imagem. Tente atualizar a tela.')
      return
    }
    setFotos((atuais) => atuais.map((foto) =>
      foto.id === fo.id ? { ...foto, url: data.signedUrl } : foto,
    ))
  }

  async function removerFoto(fo: Foto) {
    if (!window.confirm('Remover esta foto?')) return
    setErro('')

    // Fotos ainda em prévia local não possuem arquivo/registro remoto para excluir.
    if (fo.temporaria) {
      if (urlsFotosLocaisRef.current.has(fo.url)) {
        URL.revokeObjectURL(fo.url)
        urlsFotosLocaisRef.current.delete(fo.url)
      }
      setFotos((atuais) => atuais.filter((foto) => foto.id !== fo.id))
      return
    }

    const arquivo = await supabase.storage.from('os-fotos').remove([fo.path])
    if (arquivo.error) return setErro('Não foi possível remover o arquivo: ' + mensagemErro(arquivo.error))
    const { error } = await supabase.from('os_fotos').delete().eq('id', fo.id)
    if (error) return setErro('O arquivo foi removido, mas o registro da foto não: ' + mensagemErro(error))
    removerFotoPendente(os?.id ?? '', fo.id)
    setFotos((atuais) => atuais.filter((foto) => foto.id !== fo.id))
  }

  // Recibo/OS em PDF: só o dono (o funcionário não vê valores) e só com os
  // dados já carregados nesta tela. Sem servidor, sem schema novo.
  function imprimirRecibo() {
    if (!os || funcionario || !perfil) return
    const ok = imprimirReciboOS({
      oficina: {
        nome: perfil.oficina.nome,
        telefone: perfil.oficina.telefone,
        endereco: perfil.oficina.endereco,
        logoUrl: perfil.oficina.logo_url,
      },
      numero: os.numero,
      status: os.status,
      criadoEm: os.criado_em,
      cliente: { nome: os.clientes?.nome ?? '', telefone: os.clientes?.telefone },
      veiculo: os.motos
        ? { placa: os.motos.placa, marca: os.motos.marca, modelo: os.motos.modelo, tipoVeiculo: os.motos.tipo_veiculo }
        : null,
      kmEntrada: os.km_entrada,
      defeitoRelatado: os.defeito_relatado,
      responsavel: os.mecanico_id ? funcionarios.find((f) => f.id === os.mecanico_id)?.nome ?? null : null,
      itens: itens.map((i) => ({
        tipo: i.tipo,
        descricao: i.descricao,
        quantidade: i.quantidade,
        valorUnitario: Number(i.valor_unitario ?? 0),
      })),
      valorTotal: os.valor_total != null ? Number(os.valor_total) : null,
    })
    if (!ok) setErro('Não foi possível abrir a impressão neste aparelho. Abra o atendimento no navegador do computador ou do celular e tente novamente.')
  }

  // Por segurança, o servidor guarda só o hash do token: o link em claro
  // não pode ser recuperado depois. Reenviar (WhatsApp, copiar, abrir)
  // gera um link novo e invalida o anterior na hora.
  async function gerarNovoLink(): Promise<string | null> {
    if (!os || renovandoLink) return null
    if (!window.confirm('Gerar um novo link de orçamento? O link anterior deixará de funcionar na hora e o novo será válido por 30 dias.')) return null
    setRenovandoLink(true)
    setErro('')
    try {
      const { data, error } = await supabase.rpc('renovar_link_orcamento', { p_os_id: os.id })
      if (error) throw error
      if (typeof data !== 'string' || data === 'nao_permitido') throw new Error('Não foi possível gerar um novo link. Verifique se você é o dono da oficina.')
      setTokenLinkAtual(data)
      setOs((atual) => atual ? { ...atual, token_publico_expira_em: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString() } : atual)
      return data
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gerar um novo link.')
      return null
    } finally {
      setRenovandoLink(false)
    }
  }

  async function tokenParaReenvio(): Promise<string | null> {
    if (!os) return null
    const expirado = os.token_publico_expira_em && new Date(os.token_publico_expira_em).getTime() <= Date.now()
    if (tokenLinkAtual && !expirado) return tokenLinkAtual
    return gerarNovoLink()
  }

  async function copiarLink() {
    const token = await tokenParaReenvio()
    if (!token) return
    const link = `${urlSite()}orcamento/${token}`
    try {
      await navigator.clipboard.writeText(link)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      window.prompt('Copie o link do orçamento:', link)
    }
  }

  async function renovarLink() {
    await gerarNovoLink()
  }

  function dadosMsg() {
    if (!os) return null
    return { cliente: os.clientes?.nome ?? '', marca: os.motos?.marca, modelo: os.motos?.modelo, placa: os.motos?.placa ?? '', tipoVeiculo: os.motos?.tipo_veiculo }
  }

  async function enviarOrcamentoWhats() {
    const d = dadosMsg()
    if (!os || !d) return
    // Abre a janela já no clique para o navegador não bloquear o WhatsApp
    // depois da geração do novo link.
    const janela = tokenLinkAtual ? null : window.open('', '_blank')
    if (janela) janela.opener = null
    const token = await tokenParaReenvio()
    if (!token) {
      janela?.close()
      return
    }
    const link = linkWhatsApp(os.clientes?.telefone, msgOrcamento(d, `${urlSite()}orcamento/${token}`, perfil?.oficina.msg_orcamento))
    if (!link) {
      janela?.close()
      return setErro('O cliente não tem um telefone válido com DDD. Corrija no cadastro do cliente.')
    }
    if (janela) janela.location.href = link
    else window.open(link, '_blank', 'noopener')
    if (os.status === 'orcamento') mudarStatus('aguardando_aprovacao')
  }

  function avisarProntaWhats() {
    const d = dadosMsg()
    if (!os || !d) return
    const link = linkWhatsApp(os.clientes?.telefone, msgPronta(d, Number(os.valor_total), perfil?.oficina.msg_pronta))
    if (!link) return setErro('O cliente não tem um telefone válido com DDD. Corrija no cadastro do cliente.')
    window.open(link, '_blank', 'noopener')
  }

  if (carregando) return <p className="text-gray-600">Carregando...</p>
  if (!os) return <p className="rounded-lg bg-red-100 p-3 text-red-700">{erro || 'Atendimento não encontrado.'}</p>

  const entregue = os.status === 'entregue'
  const statusPermitidosFuncionario: StatusOS[] = os.status === 'aprovado'
    ? ['aprovado', 'em_andamento']
    : os.status === 'em_andamento'
      ? ['em_andamento', 'pronto']
      : [os.status]
  const funcionarioPodeAvancar = os.status === 'aprovado' || os.status === 'em_andamento'
  const opcoesStatus = funcionario ? statusPermitidosFuncionario : STATUS
  const tipoVeiculoOS = os.motos?.tipo_veiculo
  const compativeis = (item: Cat) => tipoVeiculoOS ? aplicavelAoVeiculo(item.tipo_veiculo, tipoVeiculoOS) : item.tipo_veiculo === 'ambos'
  const servicosCompativeis = servicos.filter(compativeis)
  const pecasCompativeis = pecas.filter(compativeis)
  const cat = f.tipo === 'servico' ? servicosCompativeis : pecasCompativeis
  const tab = (ativo: boolean) =>
    `flex-1 rounded-lg px-4 py-2 text-center ${ativo ? 'bg-orange-500 text-white' : 'bg-gray-100 text-gray-700'}`

  return (
    <div className="ofm-os-detail flex flex-col space-y-4">
      <Link to="/os" className="text-orange-600">← Voltar para serviços</Link>

      <div className="ofm-os-summary space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-2xl font-bold text-gray-800">Atendimento #{os.numero}</h1>
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${COR[os.status]}`}>{ROTULO[os.status]}</span>
        </div>
        {funcionario ? (
          <span className="block font-semibold text-gray-800">{os.clientes?.nome}</span>
        ) : (
          <Link to={`/clientes/${os.cliente_id}`} className="block font-semibold text-gray-800 underline">{os.clientes?.nome}</Link>
        )}
        <div className="text-sm text-gray-600">
          {formatarTelefone(os.clientes?.telefone) || 'Sem telefone'} ·{' '}
          {os.motos ? `${nomeVeiculo(os.motos.tipo_veiculo)} · ${formatarPlaca(os.motos.placa)} ${[os.motos.marca, os.motos.modelo].filter(Boolean).join(' ')}` : ''}
        </div>
        <div className="text-sm text-gray-600">
          Entrada: {new Date(os.criado_em).toLocaleDateString('pt-BR')}
          {os.km_entrada ? ` · ${os.km_entrada} km` : ''}
        </div>
        {os.defeito_relatado && <p className="rounded-lg bg-gray-50 p-3 text-gray-700">{os.defeito_relatado}</p>}
        <label className="block pt-1 text-sm text-gray-600">
          Em que etapa está o serviço?
          <select
            className={campo}
            value={os.status}
            disabled={entregue || (funcionario && !funcionarioPodeAvancar)}
            onChange={(e) => mudarStatus(e.target.value as StatusOS)}
          >
            {opcoesStatus.map((s) => (
              <option key={s} value={s}>{ROTULO[s]}</option>
            ))}
          </select>
          {funcionario && os.status === 'pronto' && <p className="mt-2 text-xs text-gray-500">Serviço marcado como pronto. Somente o dono pode confirmar a entrega.</p>}
          {funcionario && os.status !== 'aprovado' && os.status !== 'em_andamento' && os.status !== 'pronto' && os.status !== 'entregue' && <p className="mt-2 text-xs text-gray-500">Aguarde a aprovação do cliente ou uma ação do dono para alterar esta etapa.</p>}
          {entregue && <p className="mt-2 text-xs text-gray-500">Atendimento concluído. Para manter o histórico correto, não é possível mudar esta etapa nem os itens.</p>}
          {!funcionario && <p className="mt-2 rounded-lg bg-blue-50 p-3 text-xs text-blue-800">Quando houver lançamento financeiro vinculado, esta ordem de serviço não poderá ser excluída nem desvinculada do caixa. Isso preserva o histórico financeiro.</p>}
        </label>
        {!funcionario && <label className="block pt-1 text-sm text-gray-600">
          Responsável pelo atendimento
          <select className={campo} value={os.mecanico_id ?? ''} onChange={(e) => atribuirFuncionario(e.target.value)}>
            <option value="">Sem funcionário atribuído</option>
            {funcionarios.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
          </select>
        </label>}
        {!funcionario && historicoAtribuicao.length > 0 && <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600"><strong>Histórico de responsáveis</strong>{historicoAtribuicao.map((h) => <p key={h.id}>{h.funcionario_id ? funcionarios.find((f) => f.id === h.funcionario_id)?.nome ?? 'Funcionário' : 'Sem responsável'} · {new Date(h.criado_em).toLocaleString('pt-BR')}</p>)}</div>}
        {completo && !funcionario && <p className="text-xs text-gray-500">As peças são descontadas do estoque quando o trabalho começa ou quando você marca como pronto ou entregue.</p>}
      </div>

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-gray-800">{funcionario ? 'Detalhes do serviço' : 'O que será feito?'}</h2>
        {!funcionario && !entregue && <button className={botao} onClick={aberto ? fechar : () => setAberto(true)}>{aberto ? 'Cancelar' : '+ Adicionar serviço ou peça'}</button>}
      </div>

      {aberto && !funcionario && (
        <form onSubmit={salvarItem} className="space-y-3 rounded-xl bg-white p-4 shadow">
          <div className="flex gap-2">
            <button type="button" className={tab(f.tipo === 'servico')} onClick={() => setF({ ...vazio, tipo: 'servico' })}>Serviço</button>
            {completo && <button type="button" className={tab(f.tipo === 'peca')} onClick={() => setF({ ...vazio, tipo: 'peca' })}>Peça</button>}
          </div>
          <select className={campo} value={f.catId} onChange={(e) => escolherCatalogo(e.target.value)}>
            <option value="">Digitar sem escolher do catálogo</option>
            {cat.map((c) => (
              <option key={c.id} value={c.id}>{c.nome} — {formatarMoeda(c.preco)}</option>
            ))}
          </select>
          {cat.length === 0 && <p className="text-xs text-gray-500">Ainda não há {f.tipo === 'servico' ? 'serviços' : 'peças'} cadastrados para este veículo. Você pode digitar abaixo.</p>}
          <input className={campo} placeholder="Descreva o que será feito ou usado" required value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm text-gray-600">
              Quantidade
              <input className={campo} inputMode="numeric" value={f.qtd} onChange={(e) => setF({ ...f, qtd: e.target.value })} />
            </label>
            <label className="text-sm text-gray-600">
              Valor unitário (R$)
              <input className={campo} inputMode="decimal" value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} />
            </label>
          </div>
          <button className={botao + ' w-full'} disabled={salvando}>
            {salvando ? 'Salvando...' : editId ? 'Salvar alterações' : 'Adicionar'}
          </button>
        </form>
      )}

      {avisoNavegacao && <p className="rounded-lg bg-yellow-50 p-3 text-yellow-800" role="status">{avisoNavegacao}</p>}
      {erro && <p className="rounded-lg bg-red-100 p-3 text-red-700">{erro}</p>}

      {itens.length === 0 ? (
        <p className="text-gray-600">Nenhum item registrado. Use “Adicionar serviço ou peça” para montar este atendimento.</p>
      ) : (
        <ul className="space-y-2">
          {itens.map((i) => (
            <li key={i.id} className="ofm-os-item">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-gray-800">{i.descricao}</div>
                  <div className="text-sm text-gray-500">
                    {i.tipo === 'servico' ? 'Serviço' : 'Peça'} · {i.quantidade}{!funcionario && i.valor_unitario != null ? ' x ' + formatarMoeda(Number(i.valor_unitario)) : ''}
                  </div>
                </div>
                {!funcionario && <div className="font-semibold text-gray-800">{formatarMoeda(i.quantidade * Number(i.valor_unitario))}</div>}
              </div>
              {!funcionario && !entregue && <div className="mt-2 flex justify-end gap-2 text-sm">
                <button onClick={() => editar(i)} className="rounded-lg bg-gray-100 px-3 py-2">Editar</button>
                <button onClick={() => removerItem(i)} className="rounded-lg bg-red-50 px-3 py-2 text-red-700">Remover</button>
              </div>}
            </li>
          ))}
        </ul>
      )}

      {!funcionario && <div className="ofm-os-total flex items-center justify-between p-4 text-white">
        <span>Total</span>
        <span className="text-2xl font-bold text-orange-400">{formatarMoeda(Number(os.valor_total))}</span>
      </div>}

      {!funcionario && <div className="ofm-os-summary space-y-2">
        <h2 className="text-lg font-bold text-gray-800">{entregue ? 'Recibo para o cliente' : 'Ordem de serviço para imprimir'}</h2>
        <p className="text-sm text-gray-600">Gera o documento com os dados deste atendimento. Na janela de impressão, escolha “Salvar como PDF” para guardar ou enviar o arquivo.</p>
        <button className={botao + ' w-full'} onClick={imprimirRecibo}>Imprimir / salvar PDF</button>
      </div>}

      <NfseOS ordemId={os.id} clienteNome={os.clientes?.nome ?? ''} entregue={entregue} dono={!funcionario} planoCompleto={completo} />

      <NfeOS ordemId={os.id} clienteNome={os.clientes?.nome ?? ''} entregue={entregue} dono={!funcionario} planoCompleto={completo} />

      <ChecklistEntrada
        tipoVeiculo={os.motos?.tipo_veiculo}
        observacoes={observacoes}
        fotosNaOS={!funcionario && completo ? fotos.length : null}
        fotosDisponiveis={!funcionario && completo}
        onSalvar={salvarChecklistEntrada}
      />

      {!funcionario && (completo ? (
      <div ref={galeriaFotosRef} className="scroll-mt-20 space-y-3 rounded-xl bg-white p-4 shadow">
        <div className="space-y-2">
          <h2 className="text-lg font-bold text-gray-800">Fotos</h2>
          {avisoFoto && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800" role="status">{avisoFoto}</p>}
          <p className="text-sm text-gray-600">Tire uma foto agora ou escolha uma imagem já salva no celular.</p>
          <div className="grid grid-cols-2 gap-2">
            {typeof window !== 'undefined' && !('oficioUpdater' in window) && (
              Capacitor.getPlatform() !== 'web' ? (
                <button
                  type="button"
                  className={botao + ' w-full text-center'}
                  disabled={enviandoFoto || abrindoCamera}
                  onClick={() => void abrirCameraInterna()}
                >
                  {enviandoFoto ? 'Processando foto...' : abrindoCamera ? 'Abrindo câmera...' : '📷 Tirar foto'}
                </button>
              ) : (
                <label className={botao + ' cursor-pointer text-center'}>
                  {enviandoFoto ? 'Enviando...' : '📷 Tirar foto'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    hidden
                    disabled={enviandoFoto}
                    onClick={() => {
                      // O navegador pode recarregar a página ao retornar do app Câmera.
                      // Registra o estado da galeria antes de abrir a câmera externa.
                      try {
                        localStorage.setItem('oficio:camera:web-retorno', JSON.stringify({
                          osId: os.id,
                          iniciadoEm: Date.now(),
                          quantidadeAnterior: fotos.length,
                        }))
                      } catch {
                        // A captura continua disponível mesmo sem armazenamento local.
                      }
                    }}
                    onChange={(e) => {
                      const arquivos = e.currentTarget.files ? Array.from(e.currentTarget.files) : []
                      e.currentTarget.value = ''
                      if (arquivos.length) {
                        void enviarFotos(arquivos).finally(() => {
                          setRevisaoRetornoApp((versao) => versao + 1)
                        })
                      } else {
                        try {
                          localStorage.removeItem('oficio:camera:web-retorno')
                        } catch {
                          // Ignora indisponibilidade do armazenamento local.
                        }
                      }
                    }}
                  />
                </label>
              )
            )}
            <label className={botao + ' cursor-pointer text-center'}>
              {enviandoFoto ? 'Enviando...' : '🖼️ Anexar foto'}
              <input
                type="file"
                accept="image/*"
                multiple
                hidden
                disabled={enviandoFoto}
                onChange={(e) => { enviarFotos(e.target.files); e.target.value = '' }}
              />
            </label>
          </div>
        </div>
        {fotos.length === 0 ? (
          <p className="text-sm text-gray-600">Sem fotos. Elas aparecem no orçamento do cliente.</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {fotos.map((fo) => (
              <div key={fo.id} className="relative">
                <img
                  src={fo.url}
                  alt="Foto do veículo ou do serviço"
                  className="h-32 w-full rounded-lg object-cover"
                  onError={() => { void renovarUrlFoto(fo) }}
                />
                {fo.temporaria && <span className="absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-xs font-semibold text-white">Enviando...</span>}
                <button
                  type="button"
                  aria-label="Excluir foto"
                  title="Excluir foto"
                  onClick={() => removerFoto(fo)}
                  className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-red-600 text-lg font-bold leading-none text-white shadow"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
      ) : (
        <div className="rounded-xl border border-[#364152] bg-[#101925] p-4 text-sm text-slate-300">As fotos deste atendimento estão disponíveis no Plano Completo.</div>
      )

      )}

      <section className="space-y-3 rounded-xl bg-white p-4 shadow">
        <h2 className="text-lg font-bold text-gray-800">Observações do atendimento</h2>
        {observacoes.map((nota) => <article key={nota.id} className="rounded-lg bg-gray-50 p-3"><p className="whitespace-pre-wrap text-sm text-gray-700">{nota.texto}</p><p className="mt-1 text-xs text-gray-400">{new Date(nota.criado_em).toLocaleString('pt-BR')}</p></article>)}
        <form onSubmit={salvarObservacao} className="space-y-2">
          <textarea className={campo} rows={3} maxLength={2000} placeholder="Registre uma observação sobre o serviço..." value={novaObservacao} onChange={(e) => setNovaObservacao(e.target.value)} />
          <button className={botao} disabled={salvandoObservacao || !novaObservacao.trim()}>{salvandoObservacao ? 'Salvando...' : 'Adicionar observação'}</button>
        </form>
      </section>

      {cameraAberta && (
        <div
          className="fixed inset-0 z-[100] flex flex-col bg-black p-3 text-white"
          role="dialog"
          aria-modal="true"
          aria-label="Câmera do atendimento"
        >
          <div className="flex items-center justify-between gap-2 pb-3">
            <button type="button" onClick={fecharCameraInterna} className="rounded-lg bg-white/15 px-3 py-3 font-semibold">
              Fechar
            </button>
            <h2 className="min-w-0 flex-1 text-center text-sm font-bold">Enquadrar foto</h2>
            <button
              type="button"
              onClick={() => void capturarFotoInterna()}
              disabled={!cameraPronta || capturandoCamera}
              className="rounded-lg bg-orange-500 px-3 py-3 font-semibold text-white disabled:opacity-50"
            >
              {capturandoCamera ? 'Capturando...' : 'Capturar'}
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center">
            <video
              ref={videoCameraRef}
              autoPlay
              playsInline
              muted
              onCanPlay={() => setCameraPronta(true)}
              className="max-h-full w-full rounded-xl object-contain"
            />
          </div>
        </div>
      )}

      {!funcionario && <div className="ofm-os-summary space-y-2">
        <h2 className="text-lg font-bold text-gray-800">Mostre o orçamento ao cliente</h2>
        <p className="text-sm text-gray-600">Envie um link pelo WhatsApp. O cliente vê os valores e pode aprovar ou recusar, sem criar conta.</p>
        <p className="text-sm text-gray-600">Por segurança, o link não fica guardado no sistema. Para reenviar, um novo link é gerado e o anterior deixa de funcionar na hora.</p>
        <button className="w-full rounded-lg bg-green-600 px-4 py-3 font-semibold text-white disabled:opacity-50" onClick={enviarOrcamentoWhats} disabled={renovandoLink}>
          {tokenLinkAtual ? 'Enviar orçamento por WhatsApp' : 'Gerar novo link e enviar por WhatsApp'}
        </button>
        {(os.status === 'pronto' || os.status === 'entregue') && (
          <button className="w-full rounded-lg bg-green-100 px-4 py-3 font-semibold text-green-800" onClick={avisarProntaWhats}>
            Avisar cliente: veículo pronto
          </button>
        )}
        {os.token_publico_expira_em && <p className="text-xs text-gray-500">{tokenLinkAtual ? 'Link gerado agora, válido até ' : 'Link atual válido até '}{new Date(os.token_publico_expira_em).toLocaleString('pt-BR')}</p>}
        <button className="w-full rounded-lg bg-orange-100 px-4 py-2 font-semibold text-orange-800 disabled:opacity-50" onClick={renovarLink} disabled={renovandoLink}>{renovandoLink ? 'Gerando novo link...' : 'Gerar novo link (30 dias) — invalida o anterior'}</button>
        <div className="flex gap-2">
          <button className={botao + ' flex-1'} onClick={copiarLink} disabled={renovandoLink}>{copiado ? 'Link copiado!' : tokenLinkAtual ? 'Copiar link' : 'Gerar novo link e copiar'}</button>
          {tokenLinkAtual && <a className="flex-1 rounded-lg bg-gray-100 px-4 py-2 text-center text-gray-800" href={`${import.meta.env.BASE_URL}orcamento/${tokenLinkAtual}`} target="_blank" rel="noreferrer">Abrir</a>}
        </div>
      </div>}
    </div>
  )
}
