import { useState } from 'react'
import CabecalhoPagina from '../components/CabecalhoPagina'
import CatalogoServicos from './CatalogoServicos'
import CatalogoPecas from './CatalogoPecas'
import { useAuth } from '../hooks/useAuth'
import { nomeVeiculoPlural } from '../lib/veiculos'
import { temAcessoCompleto } from '../lib/assinatura'

export default function Catalogo() {
  const { perfil } = useAuth()
  const completo = temAcessoCompleto(perfil?.oficina)
  const tipoAtendimento = perfil?.oficina.tipo_atendimento ?? 'moto'
  const [aba, setAba] = useState<'servicos' | 'pecas'>('servicos')
  const tab = (ativo: boolean) =>
    `flex-1 rounded-lg px-4 py-3 text-center font-semibold ${ativo ? 'bg-orange-500 text-white' : 'bg-white text-gray-700 shadow'}`

  return (
    <div className="space-y-4">
      <CabecalhoPagina
        titulo={completo ? 'Serviços e peças' : 'Serviços da oficina'}
        descricao={`Guarde os serviços, peças e valores que sua equipe mais utiliza para agilizar os próximos atendimentos.${tipoAtendimento !== 'ambos' ? ` Catálogo configurado para ${nomeVeiculoPlural(tipoAtendimento)}.` : ''}`}
      />
      <div className="flex gap-2">
        <button className={tab(aba === 'servicos')} onClick={() => setAba('servicos')}>Serviços</button>
        {completo && <button className={tab(aba === 'pecas')} onClick={() => setAba('pecas')}>Peças e estoque</button>}
      </div>
      {aba === 'servicos' || !completo ? <CatalogoServicos /> : <CatalogoPecas />}
    </div>
  )
}
