import { useEffect } from 'react'

type SeoPagina = {
  titulo: string
  descricao: string
  caminho: string
  jsonLd?: Record<string, unknown>
}

const SITE = 'https://oficiodomotor.pages.dev'

function definirMeta(seletor: string, atributo: string, valor: string) {
  const el = document.head.querySelector<HTMLMetaElement | HTMLLinkElement>(seletor)
  if (el) el.setAttribute(atributo, valor)
}

/** Ajusta title/meta/canonical/OG da página pública e restaura ao sair. */
export function useSeoPagina({ titulo, descricao, caminho, jsonLd }: SeoPagina) {
  useEffect(() => {
    const tituloAnterior = document.title
    const url = `${SITE}${caminho}`
    document.title = titulo
    definirMeta('meta[name="description"]', 'content', descricao)
    definirMeta('link[rel="canonical"]', 'href', url)
    definirMeta('meta[property="og:title"]', 'content', titulo)
    definirMeta('meta[property="og:description"]', 'content', descricao)
    definirMeta('meta[property="og:url"]', 'content', url)
    definirMeta('meta[name="twitter:title"]', 'content', titulo)
    definirMeta('meta[name="twitter:description"]', 'content', descricao)

    let script: HTMLScriptElement | null = null
    if (jsonLd) {
      script = document.createElement('script')
      script.type = 'application/ld+json'
      script.textContent = JSON.stringify(jsonLd)
      document.head.appendChild(script)
    }
    return () => {
      document.title = tituloAnterior
      script?.remove()
    }
  }, [titulo, descricao, caminho, jsonLd])
}
