import { describe, expect, it } from 'vitest'
import {
  aplicarBusca,
  aplicarPorPagina,
  argumentosOficinasAdmin,
  argumentosPaginacao,
  argumentosRecursosAdmin,
  argumentosSolicitacoesAdmin,
  estadoPaginacaoInicial,
  limparBusca,
  normalizarMeta,
  paginaAnterior,
  podeAvancar,
  podeVoltar,
  proximaPagina,
  rotuloPaginacao,
} from '../src/lib/adminPaginacao'

describe('paginação administrativa', () => {
  it('começa na primeira página sem busca', () => {
    expect(estadoPaginacaoInicial()).toEqual({ pagina: 1, porPagina: 25, busca: '' })
    expect(argumentosPaginacao(estadoPaginacaoInicial())).toEqual({
      p_pagina: 1,
      p_por_pagina: 25,
    })
  })

  it('nova busca e troca de tamanho voltam para a primeira página', () => {
    const estado = { pagina: 4, porPagina: 25, busca: 'antiga' }
    expect(aplicarBusca(estado, '  moto  ')).toEqual({ pagina: 1, porPagina: 25, busca: 'moto' })
    expect(aplicarPorPagina(estado, 50)).toEqual({ pagina: 1, porPagina: 50, busca: 'antiga' })
    expect(limparBusca(estado)).toEqual({ pagina: 1, porPagina: 25, busca: '' })
  })

  it('limita busca a 120 caracteres e por_pagina ao máximo do servidor', () => {
    const estado = aplicarBusca(estadoPaginacaoInicial(), 'a'.repeat(200))
    expect(estado.busca).toHaveLength(120)
    expect(aplicarPorPagina(estado, 999).porPagina).toBe(200)
    expect(argumentosPaginacao({ pagina: 2, porPagina: 10, busca: ' teste ' })).toEqual({
      p_pagina: 2,
      p_por_pagina: 10,
      p_busca: 'teste',
    })
  })

  it('só avança quando o meta indica que há mais registros', () => {
    const estado = { pagina: 2, porPagina: 25, busca: '' }
    const comMais = normalizarMeta(
      { pagina: 2, por_pagina: 25, retornados: 25, tem_mais: true, busca: null },
      estado,
      25,
    )
    const semMais = { ...comMais, tem_mais: false }
    expect(podeAvancar(comMais)).toBe(true)
    expect(proximaPagina(estado, comMais).pagina).toBe(3)
    expect(podeAvancar(semMais)).toBe(false)
    expect(proximaPagina(estado, semMais).pagina).toBe(2)
    expect(proximaPagina(estado, null).pagina).toBe(2)
  })

  it('não volta além da primeira página', () => {
    expect(podeVoltar(estadoPaginacaoInicial())).toBe(false)
    expect(paginaAnterior(estadoPaginacaoInicial()).pagina).toBe(1)
    expect(paginaAnterior({ pagina: 3, porPagina: 25, busca: '' }).pagina).toBe(2)
  })

  it('normaliza meta ausente ou inválido como página única', () => {
    const estado = { pagina: 1, porPagina: 25, busca: '' }
    expect(normalizarMeta(null, estado, 7)).toEqual({
      pagina: 1,
      por_pagina: 25,
      retornados: 7,
      tem_mais: false,
      busca: null,
      oficina_id: null,
      status: null,
      plano: null,
    })
    expect(normalizarMeta({ pagina: 'x', tem_mais: 'sim' }, estado, 0).tem_mais).toBe(false)
  })

  it('inclui a oficina selecionada nos argumentos dos recursos', () => {
    const estado = { pagina: 2, porPagina: 10, busca: 'estoque' }
    expect(argumentosRecursosAdmin(estado, ' office-1 ')).toEqual({
      p_pagina: 2,
      p_por_pagina: 10,
      p_busca: 'estoque',
      p_oficina_id: 'office-1',
    })
    expect(argumentosRecursosAdmin(estado, '  ')).toEqual({
      p_pagina: 2,
      p_por_pagina: 10,
      p_busca: 'estoque',
    })
    expect(
      normalizarMeta(
        { pagina: 2, por_pagina: 10, retornados: 1, tem_mais: false, busca: 'estoque', oficina_id: 'office-1' },
        estado,
        1,
      ).oficina_id,
    ).toBe('office-1')
  })

  it('monta rótulo acessível da página atual', () => {
    const estado = estadoPaginacaoInicial()
    expect(rotuloPaginacao(estado, null)).toBe('Página 1 · 0 registros nesta página')
    expect(
      rotuloPaginacao(estado, {
        pagina: 2,
        por_pagina: 25,
        retornados: 1,
        tem_mais: true,
        busca: 'moto',
      }),
    ).toBe('Página 2 · 1 registro nesta página · há mais registros')
  })

  it('monta filtro de status ou plano das oficinas para o servidor', () => {
    const estado = { pagina: 2, porPagina: 10, busca: 'moto' }
    expect(argumentosOficinasAdmin(estado, 'ativas')).toEqual({
      p_pagina: 2, p_por_pagina: 10, p_busca: 'moto', p_status: 'ativas',
    })
    expect(argumentosOficinasAdmin(estado, 'bloqueadas').p_status).toBe('bloqueadas')
    expect(argumentosOficinasAdmin(estado, 'completo')).toEqual({
      p_pagina: 2, p_por_pagina: 10, p_busca: 'moto', p_plano: 'completo',
    })
    expect(argumentosOficinasAdmin(estado, 'todas')).toEqual({
      p_pagina: 2, p_por_pagina: 10, p_busca: 'moto',
    })
  })

  it('seletor de oficina usa busca e página pequena no servidor, sem lista completa', () => {
    expect(argumentosPaginacao(estadoPaginacaoInicial(10))).toEqual({
      p_pagina: 1,
      p_por_pagina: 10,
    })
    expect(
      argumentosPaginacao(aplicarBusca(estadoPaginacaoInicial(10), 'dono@exemplo.com')),
    ).toEqual({ p_pagina: 1, p_por_pagina: 10, p_busca: 'dono@exemplo.com' })
  })

  it('monta filtro de status das solicitações para o servidor', () => {
    const estado = { pagina: 1, porPagina: 25, busca: '' }
    expect(argumentosSolicitacoesAdmin(estado, 'pendente')).toEqual({
      p_pagina: 1, p_por_pagina: 25, p_status: 'pendente',
    })
    expect(argumentosSolicitacoesAdmin(estado, 'todas')).toEqual({
      p_pagina: 1, p_por_pagina: 25,
    })
    const meta = normalizarMeta(
      { pagina: 1, por_pagina: 25, retornados: 0, tem_mais: false, busca: null, status: 'pendente', plano: 'basico' },
      estado,
      0,
    )
    expect(meta.status).toBe('pendente')
    expect(meta.plano).toBe('basico')
  })
})
