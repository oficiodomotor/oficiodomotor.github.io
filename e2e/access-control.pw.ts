import { expect, test, type BrowserContext, type Page } from '@playwright/test'

const SUPABASE_HOST = 'fake-project.supabase.co'
const APPWRITE_PROJECT_ID = 'e2e-test-project'
const APPWRITE_FUNCTION_ID = 'oficiomotor-api'
type Papel = 'dono' | 'funcionario'
type TipoAtendimentoTeste = 'moto' | 'carro' | 'ambos'

function perfilDeTeste(papel: Papel, tipoAtendimento: TipoAtendimentoTeste = 'moto') {
  return {
    nome: papel === 'dono' ? 'Responsável E2E' : 'Funcionário E2E',
    papel,
    usuario_login: papel === 'funcionario' ? 'funcionario.e2e' : null,
    precisa_trocar_senha: false,
    oficinas: {
      id: 'oficina-e2e',
      nome: 'Oficina de Teste E2E',
      telefone: null,
      endereco: null,
      logo_url: null,
      asaas_customer_id: null,
      msg_orcamento: null,
      msg_pronta: null,
      msg_lembrete: null,
      plano: 'completo',
      status_assinatura: 'ativo',
      teste_ate: '2027-12-31',
      vencimento_assinatura: '2027-12-31',
      dia_ciclo: 1,
      cancelamento_agendado: false,
      tipo_atendimento: tipoAtendimento,
    },
  }
}

async function bloquearRedeExterna(context: BrowserContext, papel?: Papel, tipoAtendimento: TipoAtendimentoTeste = 'moto') {
  const requisicoesBloqueadas: string[] = []
  const idUsuario = papel === 'funcionario' ? 'usuario-funcionario-e2e' : 'usuario-dono-e2e'
  const usuario = {
    id: idUsuario,
    aud: 'authenticated',
    role: 'authenticated',
    email: papel === 'funcionario' ? 'funcionario@example.invalid' : 'dono@example.invalid',
    email_confirmed_at: '2026-01-01T00:00:00.000Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    is_anonymous: false,
  }
  const cors = {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': '*',
    'content-type': 'application/json',
  }

  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    const metodo = route.request().method()

    // Appwrite is kept on the local Vite origin for E2E. No production
    // Appwrite or Supabase endpoint is contacted by browser tests.
    if (url.hostname === '127.0.0.1' && url.pathname.startsWith('/v1/')) {
      const cookieHeader = route.request().headers().cookie ?? ''
      const sessionCookie = 'a_session_' + APPWRITE_PROJECT_ID + '=session-'
      const sessionValida = Boolean(papel) && cookieHeader.includes(sessionCookie + papel)
      const user = {
        $id: idUsuario,
        $createdAt: '2026-01-01T00:00:00.000Z',
        $updatedAt: '2026-01-01T00:00:00.000Z',
        name: papel === 'funcionario' ? 'Funcionário E2E' : 'Responsável E2E',
        email: papel === 'funcionario' ? 'funcionario@example.invalid' : 'dono@example.invalid',
        emailVerification: true,
        prefs: {},
        status: true,
        labels: [],
      }

      if (url.pathname === '/v1/account') {
        if (!sessionValida) {
          await route.fulfill({
            status: 401,
            headers: cors,
            body: JSON.stringify({ message: 'Sessão ausente.', code: 401, type: 'general_unauthorized' }),
          })
        } else {
          await route.fulfill({ status: 200, headers: cors, body: JSON.stringify(user) })
        }
        return
      }

      if (url.pathname === '/v1/account/sessions/current') {
        if (!sessionValida) {
          await route.fulfill({
            status: 401,
            headers: cors,
            body: JSON.stringify({ message: 'Sessão ausente.', code: 401, type: 'general_unauthorized' }),
          })
        } else {
          await route.fulfill({
            status: 200,
            headers: cors,
            body: JSON.stringify({
              $id: 'current',
              userId: idUsuario,
              provider: 'email',
              expire: '2027-01-01T00:00:00.000Z',
            }),
          })
        }
        return
      }

      if (url.pathname === '/v1/functions/' + APPWRITE_FUNCTION_ID + '/executions' && metodo === 'POST') {
        let requestData: { path?: string; xpath?: string; method?: string } = {}
        try { requestData = route.request().postDataJSON() as typeof requestData } catch { /* invalid test request */ }
        const requestPath = requestData.path ?? requestData.xpath ?? '/'
        let responseStatusCode = 200
        let responsePayload: unknown = { data: [] }

        if (requestPath === '/session') {
          if (!sessionValida || !papel) {
            responseStatusCode = 401
            responsePayload = { ok: false, error: 'unauthorized', message: 'Sessão ausente.' }
          } else {
            const perfil = perfilDeTeste(papel, tipoAtendimento)
            responsePayload = {
              authenticated: true,
              needsOnboarding: false,
              profile: {
                user: {
                  id: idUsuario,
                  nome: perfil.nome,
                  papel: papel === 'funcionario' ? 'mecanico' : 'dono',
                  usuario_login: perfil.usuario_login,
                  precisa_trocar_senha: false,
                },
                oficina: { ...perfil.oficinas, team_id: 'team-e2e' },
              },
            }
          }
        } else if (requestPath === '/admin/access') {
          responsePayload = { ok: true, isAdmin: false }
        } else if (requestPath === '/admin/offices') {
          responseStatusCode = 403
          responsePayload = { ok: false, error: 'forbidden', message: 'Acesso restrito.' }
        } else if (requestPath === '/workshop/settings') {
          responsePayload = {
            data: {
              oficina: papel ? perfilDeTeste(papel, tipoAtendimento).oficinas : null,
              codigo_convite: 'E2E12345',
            },
          }
        } else if (requestPath === '/workshop/logo') {
          responsePayload = { logo_url: null }
        } else if (requestPath === '/clients') {
          responsePayload = { data: [] }
        }

        const execution = {
          $id: 'execution-e2e',
          $createdAt: '2026-01-01T00:00:00.000Z',
          $updatedAt: '2026-01-01T00:00:00.000Z',
          functionId: APPWRITE_FUNCTION_ID,
          deploymentId: 'deployment-e2e',
          trigger: 'http',
          status: 'completed',
          requestMethod: requestData.method ?? 'GET',
          requestPath,
          responseStatusCode,
          responseBody: JSON.stringify(responsePayload),
          responseHeaders: [],
          logs: '',
          errors: '',
          duration: 0,
        }
        await route.fulfill({ status: 201, headers: cors, body: JSON.stringify(execution) })
        return
      }

      await route.fulfill({
        status: 404,
        headers: cors,
        body: JSON.stringify({ message: 'Rota E2E não simulada.', code: 404, type: 'not_found' }),
      })
      return
    }

    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') {
      await route.continue()
      return
    }

    // A folha de estilos externa é simulada localmente; o navegador nunca acessa a internet.
    if (url.hostname === 'fonts.googleapis.com') {
      await route.fulfill({
        status: 200,
        headers: { 'access-control-allow-origin': '*', 'content-type': 'text/css' },
        body: '',
      })
      return
    }

    // A consulta da Release usada no link do instalador é simulada sem acessar o GitHub.
    if (url.hostname === 'api.github.com' && url.pathname === '/repos/oficiodomotor/oficiodomotor.github.io/releases/latest') {
      if (metodo === 'OPTIONS') {
        await route.fulfill({
          status: 204,
          headers: {
            'access-control-allow-origin': '*',
            'access-control-allow-methods': 'GET,OPTIONS',
            'access-control-allow-headers': 'accept',
          },
          body: '',
        })
      } else {
        await route.fulfill({
          status: 200,
          headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' },
          body: JSON.stringify({ assets: [] }),
        })
      }
      return
    }

    if (url.hostname !== SUPABASE_HOST) {
      requisicoesBloqueadas.push(url.origin)
      await route.abort()
      return
    }

    if (metodo === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors, body: '' })
      return
    }

    if (url.pathname === '/rest/v1/usuarios' && papel) {
      await route.fulfill({
        status: 200,
        headers: cors,
        body: JSON.stringify(perfilDeTeste(papel, tipoAtendimento)),
      })
      return
    }

    if (url.pathname === '/rest/v1/rpc/admin_eh_admin') {
      await route.fulfill({ status: 200, headers: cors, body: 'false' })
      return
    }

    if (url.pathname.startsWith('/rest/v1/')) {
      await route.fulfill({ status: 200, headers: cors, body: '[]' })
      return
    }

    if (url.pathname === '/auth/v1/user') {
      await route.fulfill({ status: 200, headers: cors, body: JSON.stringify(usuario) })
      return
    }

    if (url.pathname.startsWith('/auth/v1/')) {
      await route.fulfill({ status: 200, headers: cors, body: '{}' })
      return
    }

    requisicoesBloqueadas.push(url.origin + url.pathname)
    await route.abort()
  })

  return requisicoesBloqueadas
}

async function iniciarSessao(page: Page, papel: Papel) {
  await page.context().addCookies([{
    name: 'a_session_' + APPWRITE_PROJECT_ID,
    value: 'session-' + papel,
    url: 'http://127.0.0.1:4173',
    httpOnly: true,
    secure: false,
    sameSite: 'Lax',
  }])
}

test('visitante sem sessão é encaminhado à tela de login', async ({ context, page }) => {
  const bloqueadas = await bloquearRedeExterna(context)

  await page.goto('/clientes')

  await expect(page.getByRole('heading', { name: 'Entrar na oficina' })).toBeVisible()
  expect(bloqueadas).toEqual([])
})

test('responsável autenticado consegue abrir a área de clientes', async ({ context, page }) => {
  const bloqueadas = await bloquearRedeExterna(context, 'dono')
  await iniciarSessao(page, 'dono')

  await page.goto('/clientes')

  await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible()
  await expect(page.getByText('Ainda não há clientes cadastrados.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Identidade visual: Oficina de motocicletas' })).toBeVisible()
  await expect(page.locator('.oi-fotos img[src="/img/oficina-moto-real.jpg"]')).toHaveCount(1)
  expect(bloqueadas).toEqual([])
})

test('funcionário fica restrito às rotas permitidas', async ({ context, page }) => {
  const bloqueadas = await bloquearRedeExterna(context, 'funcionario')
  await iniciarSessao(page, 'funcionario')

  await page.goto('/clientes')
  await expect(page).toHaveURL(/\/os\/?$/)
  await expect(page.getByRole('heading', { name: 'Serviços' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Novo serviço' })).toHaveCount(0)

  for (const rotaRestrita of ['/financeiro', '/lembretes', '/catalogo', '/configuracoes', '/os/nova']) {
    await page.goto(rotaRestrita)
    await expect(page).toHaveURL(/\/os\/?$/)
  }

  expect(bloqueadas).toEqual([])
})


test('oficina somente de carros recebe imagens automotivas', async ({ context, page }) => {
  const bloqueadas = await bloquearRedeExterna(context, 'dono', 'carro')
  await iniciarSessao(page, 'dono')

  await page.goto('/clientes')

  await expect(page.getByRole('region', { name: 'Identidade visual: Oficina automotiva' })).toBeVisible()
  await expect(page.locator('.oi-fotos img')).toHaveCount(1)
  await expect(page.locator('.oi-fotos img[src="/img/mecanico-carro-real.jpg"]')).toHaveCount(1)
  expect(bloqueadas).toEqual([])
})

test('oficina que atende motos e carros recebe as duas imagens', async ({ context, page }) => {
  const bloqueadas = await bloquearRedeExterna(context, 'dono', 'ambos')
  await iniciarSessao(page, 'dono')

  await page.goto('/clientes')

  await expect(page.getByRole('region', { name: 'Identidade visual: Oficina de motos e carros' })).toBeVisible()
  await expect(page.locator('.oi-fotos img')).toHaveCount(2)
  await expect(page.locator('.oi-fotos img[src="/img/oficina-moto-real.jpg"]')).toHaveCount(1)
  await expect(page.locator('.oi-fotos img[src="/img/mecanico-carro-real.jpg"]')).toHaveCount(1)
  expect(bloqueadas).toEqual([])
})

test('link de recuperação Appwrite abre diretamente o formulário de nova senha', async ({ context, page }) => {
  const bloqueadas = await bloquearRedeExterna(context)

  await page.goto('/?recovery=1&userId=usuario-e2e&secret=segredo-e2e')

  await expect(page.getByRole('heading', { name: 'Criar nova senha' })).toBeVisible()
  await expect(page.getByPlaceholder('Nova senha (mín. 8 caracteres)')).toBeVisible()
  await expect(page.getByPlaceholder('Confirme sua nova senha')).toBeVisible()
  expect(bloqueadas).toEqual([])
})
