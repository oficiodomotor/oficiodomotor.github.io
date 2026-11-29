import { describe, expect, it } from 'vitest'
import { emailInternoFuncionario, normalizarUsuarioFuncionario } from '../src/lib/funcionarioAuth'

describe('login de funcionários', () => {
  it('normaliza usuários para minúsculas e remove espaços externos', () => {
    expect(normalizarUsuarioFuncionario('  Mecanico.01  ')).toBe('mecanico.01')
  })

  it('aceita apenas usuários simples e compatíveis com o identificador interno', () => {
    expect(normalizarUsuarioFuncionario('ana')).toBe('ana')
    expect(normalizarUsuarioFuncionario('ana_silva')).toBe('ana_silva')
    expect(normalizarUsuarioFuncionario('joao-m')).toBe('joao-m')
    expect(normalizarUsuarioFuncionario('ab')).toBeNull()
    expect(normalizarUsuarioFuncionario('.ana')).toBeNull()
    expect(normalizarUsuarioFuncionario('ana@oficina.com')).toBeNull()
    expect(normalizarUsuarioFuncionario('ana silva')).toBeNull()
    expect(normalizarUsuarioFuncionario('ana!')).toBeNull()
    expect(normalizarUsuarioFuncionario('a'.repeat(25))).toBeNull()
  })

  it('gera um identificador de autenticação que não é endereço de contato', () => {
    expect(emailInternoFuncionario('mecanico')).toBe('mecanico@login-funcionario.oficiodomotor.invalid')
  })
})
