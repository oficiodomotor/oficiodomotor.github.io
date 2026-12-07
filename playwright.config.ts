import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.pw.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 4173 --strictPort',
    url: 'http://127.0.0.1:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
    env: {
      VITE_SUPABASE_URL: 'https://fake-project.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'e2e-only-anon-key',
      VITE_APPWRITE_ENDPOINT: 'http://127.0.0.1:4173/v1',
      VITE_APPWRITE_PROJECT_ID: 'e2e-test-project',
      VITE_APPWRITE_FUNCTION_ID: 'oficiomotor-api',
      VITE_APPWRITE_PUBLIC_FUNCTION_ID: 'oficiomotor-public',
      VITE_APPWRITE_PUBLIC_FUNCTION_URL: 'http://127.0.0.1:4173/v1/functions/oficiomotor-public',
      VITE_TURNSTILE_SITE_KEY: '',
    },
  },
})
