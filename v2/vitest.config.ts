import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'
const directory='./migrations'

export default defineConfig(async()=>({
  plugins:[cloudflareTest({
    wrangler:{configPath:'./wrangler.jsonc'},
    miniflare:{bindings:{PEPPER:'local-only-aaaaaaaaaaaaaaaaaaaaaaaaaaaa', TEST_MIGRATIONS:await readD1Migrations(directory)}}
  })],
  test:{include:['test/**/*.spec.ts'],setupFiles:['test/migrate.ts'],testTimeout:30000}
}))
