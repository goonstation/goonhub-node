import { DurableObject } from 'cloudflare:workers'
import {
	BANNER_CACHE_SECONDS,
	DEFAULT_CACHE_SECONDS,
	PREGEN_BANNERS,
	PREWARM_STATUS_SERVERS,
	REQTYPE_JSONTOPIC,
} from './config.js'
import { normalizeTopic, queryServer, resolveTarget, topicScheme } from './byond/query.js'
import { fetchHubData, hasHubClient } from './hub.js'
import { renderBanner } from './banners/render.js'

const QUERY_FAILED = 'Failed to query server'

/**
 * The single stateful piece of the service. One instance (named "global")
 * handles all game server traffic so that concurrent identical queries share
 * one connection and one cached result, as Redis did before.
 *
 * Its SQLite storage holds:
 *   cache  game server replies and failures, each with an expiry
 *   files  the latest hub data and the pre-generated banners
 */
export class ByondLink extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env)
		this.sql = ctx.storage.sql
		/** @type {Map<string, Promise<any>>} queries currently in flight */
		this.inflight = new Map()

		this.sql.exec(`CREATE TABLE IF NOT EXISTS cache (
			key TEXT PRIMARY KEY,
			response TEXT,
			error TEXT,
			expires INTEGER NOT NULL
		)`)
		this.sql.exec(`CREATE TABLE IF NOT EXISTS files (
			key TEXT PRIMARY KEY,
			data BLOB NOT NULL,
			updated INTEGER NOT NULL
		)`)
	}

	get timeoutMs() {
		return parseInt(this.env.TOPIC_TIMEOUT_MS, 10) || 20000
	}

	get gameServers() {
		const servers = this.env.GAME_SERVERS
		return typeof servers === 'string' ? JSON.parse(servers) : servers || {}
	}

	/**
	 * Query a game server. Failures come back as { error } rather than being
	 * thrown, because the runtime logs errors thrown out of a Durable Object
	 * as uncaught exceptions.
	 * @param {{ ip?: string, port?: string|number, server?: string }} target
	 * @param {string|object} topic
	 * @param {object} [options] See #query
	 * @returns {Promise<{ response: any, meta: object } | { error: string }>}
	 */
	async query(target, topic, options) {
		try {
			return await this.#query(target, topic, options)
		} catch (e) {
			return { error: e.message }
		}
	}

	/**
	 * Query a game server, sharing cached and in-flight results.
	 * @param {{ ip?: string, port?: string|number, server?: string }} target
	 * @param {string|object} topic
	 * @param {object} [options]
	 * @param {boolean} [options.bypassCache] Ignore any cached reply
	 * @param {number} [options.cacheTime] Seconds to cache the reply for
	 * @returns {Promise<{ response: any, meta: object }>}
	 */
	async #query(target, topic, { bypassCache = false, cacheTime = DEFAULT_CACHE_SECONDS } = {}) {
		const { ip, port } = resolveTarget(target, this.gameServers)
		topic = normalizeTopic(topic)
		const key = `${ip}-${port}-${topic}`
		const meta = {
			cache: 'miss',
			cacheExpires: cacheTime,
			jsontopic: topicScheme(ip).reqtype === REQTYPE_JSONTOPIC,
		}

		if (!bypassCache) {
			const now = Date.now()
			const row = this.sql
				.exec('SELECT response, error, expires FROM cache WHERE key = ? AND expires > ?', key, now)
				.toArray()[0]
			if (row) {
				// A recent failure is cached so we don't hammer a server that is down
				if (row.error) throw new Error(row.error)
				meta.cache = 'hit'
				meta.cacheExpires = Math.floor((row.expires - now) / 1000)
				return { response: JSON.parse(row.response), meta }
			}
		}

		let pending = this.inflight.get(key)
		if (!pending) {
			pending = this.#fetchAndCache(key, { ip, port }, topic, cacheTime)
			this.inflight.set(key, pending)
			pending.finally(() => this.inflight.delete(key)).catch(() => {})
		}
		return { response: await pending, meta }
	}

	async #fetchAndCache(key, target, topic, cacheTime) {
		const expires = Date.now() + cacheTime * 1000
		let response
		try {
			response = await queryServer(target, topic, this.timeoutMs)
		} catch (e) {
			this.sql.exec(
				'INSERT OR REPLACE INTO cache (key, response, error, expires) VALUES (?, NULL, ?, ?)',
				key, QUERY_FAILED, expires,
			)
			throw new Error(e.message)
		}
		if (response) {
			this.sql.exec(
				'INSERT OR REPLACE INTO cache (key, response, error, expires) VALUES (?, ?, NULL, ?)',
				key, JSON.stringify(response), expires,
			)
		}
		return response
	}

	/**
	 * Get a PNG banner for a game server.
	 * @param {string} name Already sanitized banner name
	 * @param {string} ip
	 * @param {number} port
	 * @returns {Promise<Uint8Array>}
	 */
	async getBanner(name, ip, port) {
		const isPregen = PREGEN_BANNERS.some(b => b.name === name && b.ip === ip && b.port === port)
		if (isPregen) {
			// Rendered by the cron job, so return it as is
			const stored = this.#getFile(`banner:${name}`)
			if (stored) return stored
		}

		const cacheKey = `banner-cache:${name}`
		const cached = this.#getFile(cacheKey, Date.now() - BANNER_CACHE_SECONDS * 1000)
		if (cached) return cached

		// Rendered as offline if the query fails
		const serverData = (await this.query({ ip, port }, 'status')).response
		const png = await renderBanner({ name, online: !!serverData, players: serverData?.players })
		this.#putFile(cacheKey, png)
		return png
	}

	/** The latest hub data, or null if none has been fetched. */
	getHubData() {
		const data = this.#getFile('hub')
		return data ? JSON.parse(new TextDecoder().decode(data)) : null
	}

	/** Called by the cron trigger once a minute. */
	async runScheduledTasks() {
		const tasks = {
			status: () => this.#warmStatus(),
			banners: () => this.#pregenBanners(),
			hub: () => this.#updateHub(),
			cleanup: () => this.#cleanup(),
		}
		const names = Object.keys(tasks)
		const results = await Promise.allSettled(names.map(n => tasks[n]()))
		results.forEach((result, i) => {
			if (result.status === 'rejected') {
				console.error(`[tasks] ${names[i]} failed: ${result.reason?.message || result.reason}`)
			}
		})
	}

	async #warmStatus() {
		await Promise.all(PREWARM_STATUS_SERVERS.map(server =>
			this.query({ ip: server.ip, port: server.port }, 'status', { bypassCache: true }),
		))
	}

	async #pregenBanners() {
		await Promise.all(PREGEN_BANNERS.map(async banner => {
			const { response: serverData } = await this.query({ ip: banner.ip, port: banner.port }, 'status')
			const png = await renderBanner({
				name: banner.name,
				online: !!serverData,
				players: serverData?.players,
			})
			this.#putFile(`banner:${banner.name}`, png)
		}))
	}

	async #updateHub() {
		if (!hasHubClient) return
		const data = await fetchHubData(this.timeoutMs)
		this.#putFile('hub', new TextEncoder().encode(JSON.stringify(data)))
	}

	#cleanup() {
		const now = Date.now()
		this.sql.exec('DELETE FROM cache WHERE expires <= ?', now)
		this.sql.exec(
			"DELETE FROM files WHERE key LIKE 'banner-cache:%' AND updated <= ?",
			now - BANNER_CACHE_SECONDS * 1000,
		)
	}

	#getFile(key, newerThan = 0) {
		const row = this.sql
			.exec('SELECT data FROM files WHERE key = ? AND updated > ?', key, newerThan)
			.toArray()[0]
		return row ? new Uint8Array(row.data) : null
	}

	#putFile(key, data) {
		this.sql.exec(
			'INSERT OR REPLACE INTO files (key, data, updated) VALUES (?, ?, ?)',
			key, data, Date.now(),
		)
	}
}
