import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { FAKE_BYOND_PORT } from './fake-byond-server.js'

const BASE = 'https://node.goonhub.com'
const fake = `ip=127.0.0.1&port=${FAKE_BYOND_PORT}`
const auth = { Authorization: `Basic ${btoa('user:pass')}` }

function get(path, init) {
	return exports.default.fetch(new Request(BASE + path, init))
}

async function hits(topic) {
	const res = await get(`/wiz/relay?server=fake&data=${encodeURIComponent(`count&topic=${topic}`)}`, { headers: auth })
	return parseInt((await res.json()).response.count, 10)
}

describe('/status', () => {
	it('queries a server by ip and port, then serves from cache', async () => {
		const first = await get(`/status?${fake}`)
		expect(first.status).toBe(200)
		const body = await first.json()
		expect(body.response).toEqual({ players: '5', mode: 'secret' })
		expect(body.meta).toMatchObject({ cache: 'miss', cacheExpires: 60, jsontopic: false })

		const second = await (await get(`/status?${fake}`)).json()
		expect(second.meta.cache).toBe('hit')
		expect(second.meta.cacheExpires).toBeLessThanOrEqual(60)
		expect(await hits('status')).toBe(1)
	})

	it('queries a server by configured name', async () => {
		const res = await get('/status?server=fake')
		expect(res.status).toBe(200)
		expect((await res.json()).response.players).toBe('5')
	})

	it('rejects inactive or unknown servers', async () => {
		expect((await get('/status?server=off')).status).toBe(500)
		expect((await get('/status?server=nope')).status).toBe(500)
		expect(await (await get('/status')).json()).toEqual({ message: 'Unable to query server' })
	})

	it('caches failures to reach a server', async () => {
		const res = await get('/status?ip=127.0.0.1&port=1')
		expect(res.status).toBe(500)
		expect((await get('/status?ip=127.0.0.1&port=1')).status).toBe(500)
	})
})

describe('/wiz/relay', () => {
	it('needs basic auth', async () => {
		expect((await get('/wiz/relay?server=fake&data=status')).status).toBe(401)
		const wrong = { Authorization: `Basic ${btoa('user:nope')}` }
		expect((await get('/wiz/relay?server=fake&data=status', { headers: wrong })).status).toBe(401)
	})

	it('relays a topic without caching', async () => {
		const res = await get('/wiz/relay?server=fake&data=hello%3D1', { headers: auth })
		expect(res.status).toBe(200)
		expect(await res.json()).toEqual({ response: { echo: '?hello=1' } })
		await get('/wiz/relay?server=fake&data=hello%3D1', { headers: auth })
		expect(await hits('hello=1')).toBe(2)
	})

	it('needs data', async () => {
		const res = await get('/wiz/relay?server=fake', { headers: auth })
		expect(res.status).toBe(500)
		expect(await res.json()).toEqual({ message: 'No data to relay' })
	})

	it('shares one connection between identical concurrent queries', async () => {
		const results = await Promise.all(
			Array.from({ length: 5 }, () => get('/wiz/relay?server=fake&data=slow', { headers: auth })),
		)
		for (const res of results) expect(await res.json()).toEqual({ response: { slow: 'done' } })
		expect(await hits('slow')).toBe(1)
	})

	it('times out on a server that never replies', async () => {
		const res = await get('/wiz/relay?server=fake&data=hang', { headers: auth })
		expect(res.status).toBe(500)
	})
})

describe('/banner', () => {
	it('renders a PNG for an online server', async () => {
		const res = await get(`/banner?name=Test-1!&add=127.0.0.1&port=${FAKE_BYOND_PORT}`)
		expect(res.status).toBe(200)
		expect(res.headers.get('Content-Type')).toBe('image/png')
		const bytes = new Uint8Array(await res.arrayBuffer())
		expect([...bytes.subarray(1, 4)]).toEqual([0x50, 0x4e, 0x47])
	})

	it('renders a PNG for an offline server', async () => {
		const res = await get('/banner?name=DOWN&add=127.0.0.1&port=1')
		expect(res.status).toBe(200)
		expect(res.headers.get('Content-Type')).toBe('image/png')
	})

	it('needs a name, address and port', async () => {
		expect((await get('/banner?name=x&add=1.2.3.4')).status).toBe(400)
		expect((await get('/banner?name=!!!&add=1.2.3.4&port=1')).status).toBe(400)
	})
})

describe('/hub', () => {
	it('errors before any hub data is fetched', async () => {
		const res = await get('/hub')
		expect(res.status).toBe(500)
		expect(await res.json()).toEqual({ message: 'Unable to query hub' })
	})
})

describe('CORS and errors', () => {
	it('allows listed origins only', async () => {
		const ok = await get('/hub', { headers: { Origin: 'https://goonhub.com' } })
		expect(ok.headers.get('Access-Control-Allow-Origin')).toBe('https://goonhub.com')
		expect(ok.headers.get('Access-Control-Allow-Credentials')).toBe('true')

		const other = await get('/hub', { headers: { Origin: 'https://evil.example' } })
		expect(other.headers.get('Access-Control-Allow-Origin')).toBeNull()
	})

	it('answers preflight requests', async () => {
		const res = await get('/status', {
			method: 'OPTIONS',
			headers: { Origin: 'https://wiki.ss13.co', 'Access-Control-Request-Method': 'GET' },
		})
		expect(res.status).toBe(204)
		expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://wiki.ss13.co')
		expect(res.headers.get('Access-Control-Allow-Methods')).toBe('GET')
	})

	it('returns 404 for unknown routes', async () => {
		const res = await get('/nope')
		expect(res.status).toBe(404)
		expect(await res.json()).toEqual({ error: "Sorry can't find that!" })
	})
})
