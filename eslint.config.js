import js from '@eslint/js'
import globals from 'globals'

export default [
	{ ignores: ['node_modules/', '.wrangler/', 'src/generated/', 'src/banners/atlas-data.js', 'bin/', 'package-lock.json.backup'] },
	js.configs.recommended,
	{
		files: ['src/**/*.js', 'test/**/*.test.js'],
		languageOptions: { globals: { ...globals.serviceworker } },
	},
	{
		files: ['scripts/**/*.js', 'tools/**/*.js', 'test/fake-byond-server.js', 'test/global-setup.js', '*.config.js'],
		languageOptions: { globals: { ...globals.node } },
	},
]
