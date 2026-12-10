import { Account, Client, ExecutionMethod, Functions, ID } from 'appwrite'

const endpoint = (import.meta.env.VITE_APPWRITE_ENDPOINT as string | undefined) || 'https://nyc.cloud.appwrite.io/v1'
const projectId = (import.meta.env.VITE_APPWRITE_PROJECT_ID as string | undefined) || '6b15f1490026afaa0c2c'
const functionId = (import.meta.env.VITE_APPWRITE_FUNCTION_ID as string | undefined) || 'oficiomotor-api'
const publicFunctionId = (import.meta.env.VITE_APPWRITE_PUBLIC_FUNCTION_ID as string | undefined) || '6b1606ad001a04e06e14'
const publicFunctionUrl = ((import.meta.env.VITE_APPWRITE_PUBLIC_FUNCTION_URL as string | undefined) || 'https://oficiomotor-health.nyc.appwrite.run')?.replace(/\/$/, '')

export const appwriteConfigurado = Boolean(endpoint && projectId && functionId)

export const client = new Client()
  .setEndpoint(endpoint || 'https://nyc.cloud.appwrite.io/v1')
  .setProject(projectId || '6b15f1490026afaa0c2c')

export const account = new Account(client)
export const functions = new Functions(client)
export { ID }

export class ApiError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status: number, code = 'request_failed') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

type ExecutionResult = {
  responseStatusCode: number
  responseBody: string
}

export async function invokeApi<T>(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  if (!functionId) {
    throw new ApiError('O backend Appwrite ainda não está configurado.', 503, 'backend_not_configured')
  }

  let execution: ExecutionResult
  try {
    // The Appwrite Functions service injects x-appwrite-user-jwt from the
    // authenticated session attached to this SDK client. It is a reserved
    // runtime header and must not be supplied through createExecution().
    execution = await functions.createExecution({
      functionId,
      body: body === undefined ? '{}' : JSON.stringify(body),
      async: false,
      xpath: path,
      method: {
        GET: ExecutionMethod.GET,
        POST: ExecutionMethod.POST,
        PATCH: ExecutionMethod.PATCH,
        DELETE: ExecutionMethod.DELETE,
      }[method],
      headers: {
        'content-type': 'application/json',
      },
    }) as ExecutionResult
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : 'Não foi possível acessar o backend.'
    throw new ApiError(message, 0, 'function_execution_failed')
  }

  let payload: unknown = null
  if (execution.responseBody) {
    try {
      payload = JSON.parse(execution.responseBody)
    } catch {
      payload = null
    }
  }

  if (execution.responseStatusCode < 200 || execution.responseStatusCode >= 300) {
    const error = payload && typeof payload === 'object'
      ? payload as { message?: string; error?: string }
      : {}
    throw new ApiError(
      error.message || 'Não foi possível concluir a solicitação.',
      execution.responseStatusCode,
      error.error || 'request_failed',
    )
  }

  return payload as T
}


export async function invokePublicApi<T>(
  method: "GET" | "POST",
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  if (!publicFunctionId) {
    throw new ApiError(
      "O serviço público de orçamentos ainda não está configurado.",
      503,
      "public_backend_not_configured",
    );
  }

  let execution: ExecutionResult;
  try {
    execution = await functions.createExecution({
      functionId: publicFunctionId,
      body: body === undefined ? "{}" : JSON.stringify(body),
      async: false,
      xpath: path,
      method: method === "GET" ? ExecutionMethod.GET : ExecutionMethod.POST,
      headers: { "content-type": "application/json" },
    }) as ExecutionResult;
  } catch (cause) {
    const message = cause instanceof Error
      ? cause.message
      : "Não foi possível consultar o orçamento.";
    throw new ApiError(message, 0, "public_function_execution_failed");
  }

  let payload: unknown = null;
  if (execution.responseBody) {
    try {
      payload = JSON.parse(execution.responseBody);
    } catch {
      payload = null;
    }
  }

  if (execution.responseStatusCode < 200 || execution.responseStatusCode >= 300) {
    const error = payload && typeof payload === "object"
      ? payload as { message?: string; error?: string }
      : {};
    throw new ApiError(
      error.message || "Não foi possível concluir a solicitação.",
      execution.responseStatusCode,
      error.error || "public_request_failed",
    );
  }

  return payload as T;
}

export function publicQuotePhotoUrl(token: string, photoId: string): string {
  if (!publicFunctionUrl) return ''
  return publicFunctionUrl +
    '/quote/' + encodeURIComponent(token) +
    '/photos/' + encodeURIComponent(photoId)
}

export function notifyAuthChanged(event = 'SIGNED_IN') {
  window.dispatchEvent(new CustomEvent('appwrite-auth-changed', { detail: event }))
}
