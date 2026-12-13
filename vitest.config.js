import { defineConfig } from 'vitest/config'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { FAKE_BYOND_PORT } from './test/fake-byond-server.js'

export default defineConfig({
	plugins: [
		cloudflareTest({
			wrangler: { configPath: './wrangler.jsonc' },
			miniflare: {
				bindings: {
					ENVIRONMENT: 'production',
					API_PRIVATE_USER: 'user',
					API_PRIVATE_PASS: 'pass',
					TOPIC_TIMEOUT_MS: '1000',
					GAME_SERVERS: {
						fake: { active: true, address: '127.0.0.1', port: FAKE_BYOND_PORT },
						off: { active: false, address: '127.0.0.1', port: FAKE_BYOND_PORT },
					},
				},
			},
		}),
	],
	test: {
		globalSetup: ['./test/global-setup.js'],
	},
})
