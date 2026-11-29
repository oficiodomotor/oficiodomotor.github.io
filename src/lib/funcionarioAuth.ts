export const DOMINIO_LOGIN_FUNCIONARIO = 'login-funcionario.oficiodomotor.invalid'

export function normalizarUsuarioFuncionario(valor: string): string | null {
  const usuario = valor.trim().toLowerCase()
  return /^[a-z0-9][a-z0-9._-]{1,22}[a-z0-9]$/.test(usuario) ? usuario : null
}

export function emailInternoFuncionario(usuario: string): string {
  return usuario + '@' + DOMINIO_LOGIN_FUNCIONARIO
}
