import { describe, expect, it } from 'vitest'
import { parseTopicResponse, resolveTarget } from '../src/byond/query.js'
import { RESTYPE_JSON, RESTYPE_URLLIST } from '../src/config.js'
import { parseHubData } from '../src/hub.js'
import { bannerText, renderBanner } from '../src/banners/render.js'

describe('topic replies', () => {
	it('parses URL list and JSON replies', () => {
		expect(parseTopicResponse('a=1&b=x%20y\u0000', RESTYPE_URLLIST)).toEqual({ a: '1', b: 'x y' })
		expect(parseTopicResponse('{"a":1}', RESTYPE_JSON)).toEqual({ a: 1 })
	})

	it('resolves configured servers', () => {
		const servers = { dev: { active: true, address: 'dev.example', port: 1 } }
		expect(resolveTarget({ server: 'dev' }, servers)).toEqual({ ip: 'dev.example', port: 1 })
		expect(resolveTarget({ ip: 'a.example', port: '2' }, servers)).toEqual({ ip: 'a.example', port: 2 })
		expect(() => resolveTarget({ server: 'nope' }, servers)).toThrow()
	})
})

describe('parseHubData', () => {
	const entry = (id, status, players) => `world.${id}=${id};url=byond://x${id};status=${encodeURIComponent(status)};players=${players}`
	const raw = encodeURIComponent(`version=1;worlds=${[
		entry(1, 'Goonstation', 40),
		entry(2, 'bad word here', 3),
		entry(3, 'spicy server', 7),
	].join('&')}`)

	it('drops illegal entries and flags adult ones', () => {
		const servers = parseHubData(raw, { illegal: ['bad'], adult: ['spicy'] })
		expect(servers.map(s => s.status)).toEqual(['Goonstation', 'spicy server'])
		expect(servers[0]).toMatchObject({ id: '1', players: 40, meta: {} })
		expect(servers[1].meta.adult).toBe(true)
	})
})

describe('banners', () => {
	it('words the status line like before', () => {
		expect(bannerText(true, 1)).toBe('Currently Playing, there is 1 player.')
		expect(bannerText(true, '12')).toBe('Currently Playing, there are 12 players.')
		expect(bannerText(false)).toBe('ERROR COMMUNICATING WITH SERVER.')
	})

	it('renders a valid 374x30 PNG', async () => {
		const png = await renderBanner({ name: 'GOON1', online: true, players: 42 })
		const view = new DataView(png.buffer, png.byteOffset)
		expect([...png.subarray(12, 16)].map(c => String.fromCharCode(c)).join('')).toBe('IHDR')
		expect(view.getUint32(16)).toBe(374)
		expect(view.getUint32(20)).toBe(30)
	})
})
