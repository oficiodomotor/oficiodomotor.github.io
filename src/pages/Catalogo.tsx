import { useState } from 'react'
import CatalogoServicos from './CatalogoServicos'
import CatalogoPecas from './CatalogoPecas'
import { useAuth } from '../hooks/useAuth'
import { nomeVeiculoPlural } from '../lib/veiculos'

export default function Catalogo() {
  const { perfil } = useAuth()
  const completo = perfil?.oficina.plano === 'completo'
  const tipoAtendimento = perfil?.oficina.tipo_atendimento ?? 'moto'
  const [aba, setAba] = useState<'servicos' | 'pecas'>('servicos')
  const tab = (ativo: boolean) =>
    `flex-1 rounded-lg px-4 py-3 text-center font-semibold ${ativo ? 'bg-orange-500 text-white' : 'bg-white text-gray-700 shadow'}`

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-800">{completo ? 'Serviços e peças' : 'Serviços da oficina'}</h1>
        <p className="mt-1 text-sm text-gray-600">
          Guarde os itens e valores mais usados para não precisar digitar tudo novamente.
          {tipoAtendimento !== 'ambos' && ` Este catálogo está configurado para ${nomeVeiculoPlural(tipoAtendimento)}.`}
        </p>
      </div>
      <div className="flex gap-2">
        <button className={tab(aba === 'servicos')} onClick={() => setAba('servicos')}>Serviços</button>
        {completo && <button className={tab(aba === 'pecas')} onClick={() => setAba('pecas')}>Peças e estoque</button>}
      </div>
      {aba === 'servicos' || !completo ? <CatalogoServicos /> : <CatalogoPecas />}
    </div>
  )
}
