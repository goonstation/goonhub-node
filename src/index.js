import { CORS_ORIGINS } from './config.js'

export { ByondLink } from './byond-link.js'

/** The one ByondLink instance everything goes through. */
function byondLink(env) {
	return env.BYOND_LINK.get(env.BYOND_LINK.idFromName('global'))
}

function json(body, status = 200, headers = {}) {
	return Response.json(body, { status, headers })
}

// Routes

async function status(url, env) {
	const server = url.searchParams.get('server')
	const target = server
		? { server }
		: { ip: url.searchParams.get('ip'), port: url.searchParams.get('port') }
	const result = await byondLink(env).query(target, 'status')
	if (result.error) return json({ message: 'Unable to query server' }, 500)
	return json({ response: result.response, meta: result.meta })
}

async function banner(url, env) {
	// Sanitize the name a little
	const name = (url.searchParams.get('name') || '').replace(/[^A-Za-z0-9]/g, '').substring(0, 7)
	const address = url.searchParams.get('add')
	const port = parseInt(url.searchParams.get('port'), 10)
	if (!name || !address || !port) return new Response(null, { status: 400 })

	try {
		const png = await byondLink(env).getBanner(name, address, port)
		return new Response(png, {
			headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=60' },
		})
	} catch (e) {
		console.error('[banner]', e.message)
		return new Response(null, { status: 500 })
	}
}

async function hub(url, env) {
	const data = await byondLink(env).getHubData()
	if (!data) return json({ message: 'Unable to query hub' }, 500)
	return json({ response: data })
}

async function relay(url, env) {
	const server = url.searchParams.get('server') || 'dev'
	const data = url.searchParams.get('data')
	if (!data) return json({ message: 'No data to relay' }, 500)
	const result = await byondLink(env).query({ server }, data, { bypassCache: true })
	if (result.error) return json({ message: 'Unable to query server' }, 500)
	return json({ response: result.response })
}

const publicRoutes = { '/status': status, '/banner': banner, '/hub': hub }
const privateRoutes = { '/wiz/relay': relay }

// Middleware

function corsHeaders(request, env) {
	const origin = request.headers.get('Origin')
	if (env.ENVIRONMENT !== 'production') return { 'Access-Control-Allow-Origin': '*' }
	if (!origin || !CORS_ORIGINS.includes(origin)) return { Vary: 'Origin' }
	return {
		'Access-Control-Allow-Origin': origin,
		'Access-Control-Allow-Credentials': 'true',
		Vary: 'Origin',
	}
}

function preflight(request, cors) {
	const headers = { ...cors, 'Access-Control-Allow-Methods': 'GET', 'Content-Length': '0' }
	const requested = request.headers.get('Access-Control-Request-Headers')
	if (requested) headers['Access-Control-Allow-Headers'] = requested
	return new Response(null, { status: 204, headers })
}

const encoder = new TextEncoder()

/** Compare two strings without leaking where they differ through timing. */
function safeEqual(a, b) {
	const aBytes = encoder.encode(a)
	const bBytes = encoder.encode(b)
	if (aBytes.length !== bBytes.length) {
		crypto.subtle.timingSafeEqual(aBytes, aBytes)
		return false
	}
	return crypto.subtle.timingSafeEqual(aBytes, bBytes)
}

function isAuthorized(request, env) {
	if (!env.API_PRIVATE_USER || !env.API_PRIVATE_PASS) return false
	const header = request.headers.get('Authorization') || ''
	const match = header.match(/^Basic\s+(.+)$/i)
	if (!match) return false
	let decoded
	try {
		decoded = atob(match[1])
	} catch {
		return false
	}
	const sep = decoded.indexOf(':')
	if (sep === -1) return false
	// Check both parts so a wrong user takes as long as a wrong password
	const userOk = safeEqual(decoded.slice(0, sep), env.API_PRIVATE_USER)
	const passOk = safeEqual(decoded.slice(sep + 1), env.API_PRIVATE_PASS)
	return userOk && passOk
}

async function route(request, env, url) {
	if (request.method !== 'GET' && request.method !== 'HEAD') {
		return json({ error: "Sorry can't find that!" }, 404)
	}

	const ip = request.headers.get('CF-Connecting-IP') || 'unknown'
	const { success } = await env.RATE_LIMITER.limit({ key: ip })
	if (!success) return json({ error: 'Too many requests, please try again later' }, 429)

	const path = url.pathname.replace(/\/+$/, '') || '/'
	if (publicRoutes[path]) return publicRoutes[path](url, env)
	if (privateRoutes[path]) {
		if (!isAuthorized(request, env)) return new Response(null, { status: 401 })
		return privateRoutes[path](url, env)
	}
	return json({ error: "Sorry can't find that!" }, 404)
}

export default {
	async fetch(request, env) {
		const url = new URL(request.url)
		const cors = corsHeaders(request, env)
		if (request.method === 'OPTIONS') return preflight(request, cors)

		let response
		try {
			response = await route(request, env, url)
		} catch (e) {
			response = json({ error: e.message }, 500)
		}

		// Only log failures, as before
		if (response.status >= 400) {
			const ip = request.headers.get('CF-Connecting-IP') || '-'
			console.log(`${ip} "${request.method} ${url.pathname}${url.search}" ${response.status}`)
		}

		response = new Response(response.body, response)
		for (const [name, value] of Object.entries(cors)) response.headers.set(name, value)
		return response
	},

	async scheduled(controller, env, ctx) {
		ctx.waitUntil(byondLink(env).runScheduledTasks())
	},
}
