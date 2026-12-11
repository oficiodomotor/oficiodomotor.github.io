import { describe, expect, it } from 'vitest'
import { escolherAssetInstalador } from '../src/lib/urlSite'

const assets = [
  { name: 'latest.json', browser_download_url: 'https://github.com/x/releases/download/desktop-v1.1.94/latest.json' },
  { name: 'OficioDoMotor-1.1.94-win-arm64.exe', browser_download_url: 'https://github.com/x/releases/download/desktop-v1.1.94/OficioDoMotor-1.1.94-win-arm64.exe' },
  { name: 'OficioDoMotor-1.1.94-win-x64.exe', browser_download_url: 'https://github.com/x/releases/download/desktop-v1.1.94/OficioDoMotor-1.1.94-win-x64.exe' },
  { name: 'OficioDoMotor-1.1.94-win.exe', browser_download_url: 'https://github.com/x/releases/download/desktop-v1.1.94/OficioDoMotor-1.1.94-win.exe' },
]

describe('download direto do instalador Windows', () => {
  it('escolhe o asset x64 da release mais recente', () => {
    expect(escolherAssetInstalador(assets, '-win-x64.exe')).toBe(
      'https://github.com/x/releases/download/desktop-v1.1.94/OficioDoMotor-1.1.94-win-x64.exe'
    )
  })

  it('retorna null sem assets ou sem o sufixo', () => {
    expect(escolherAssetInstalador(undefined, '-win-x64.exe')).toBeNull()
    expect(escolherAssetInstalador(assets, '-mac.dmg')).toBeNull()
  })
})
