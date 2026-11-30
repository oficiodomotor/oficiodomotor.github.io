import { useAuth } from '../hooks/useAuth'
import './identidade-oficina.css'

export default function IdentidadeOficina() {
  const { perfil } = useAuth()
  const tipo = perfil?.oficina.tipo_atendimento ?? 'moto'
  const titulo = tipo === 'moto' ? 'Oficina de motocicletas' : tipo === 'carro' ? 'Oficina automotiva' : 'Oficina de motos e carros'
  return (
    <section className={`oficina-identidade oficina-identidade--${tipo}`} aria-label={`Identidade visual: ${titulo}`} data-tipo-atendimento={tipo}>
      <div className="oi-fotos" aria-hidden="true">
        {tipo !== 'carro' && <img src="/img/oficina-moto-real.jpg" alt="" />}
        {tipo !== 'moto' && <img src="/img/mecanico-carro-real.jpg" alt="" />}
      </div>
      <div className="oi-sombra" />
      <div className="oi-conteudo">
        <span>OFÍCIO DO MOTOR · GESTÃO PARA OFICINAS</span>
        <strong>{titulo}</strong>
        <small>{tipo === 'moto' ? 'Cada detalhe da rotina sobre duas rodas.' : tipo === 'carro' ? 'Organização para cada serviço automotivo.' : 'Uma gestão completa para os dois mundos.'}</small>
      </div>
      <span className="oi-marca" aria-hidden="true">{tipo === 'moto' ? '🏍️' : tipo === 'carro' ? '🚗' : '🏍️  🚗'}</span>
    </section>
  )
}
