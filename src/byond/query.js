import {
	JSON_TOPIC_SERVERS,
	REQTYPE_JSONTOPIC,
	REQTYPE_RAWTOPIC,
	RESTYPE_JSON,
	RESTYPE_URLLIST,
} from '../config.js'
import sendTopic from 'byond-wire'

/**
 * Work out which host and port to query.
 * @param {object} target
 * @param {string} [target.ip]
 * @param {string|number} [target.port]
 * @param {string} [target.server] A key of the GAME_SERVERS config
 * @param {object} gameServers The GAME_SERVERS config
 * @returns {{ ip: string, port: number }}
 */
export function resolveTarget({ ip = null, port = null, server = null }, gameServers) {
	if (server) {
		const config = gameServers?.[server]
		if (config?.active) {
			ip = config.address
			port = config.port
		}
	}
	port = parseInt(port, 10)
	if (!ip || !port) throw new Error('Unable to figure out who to query')
	return { ip, port }
}

/** Normalize a topic given as a string or an object of query params. */
export function normalizeTopic(topic) {
	return typeof topic === 'object' ? new URLSearchParams(topic).toString() : String(topic)
}

/** The request and response formats a server uses. */
export function topicScheme(ip) {
	return JSON_TOPIC_SERVERS[ip] || { reqtype: REQTYPE_RAWTOPIC, restype: RESTYPE_URLLIST }
}

/**
 * Turn a raw topic reply into an object.
 * @param {string|number|null} raw
 * @param {number} restype
 */
export function parseTopicResponse(raw, restype) {
	if (typeof raw !== 'string') return raw
	// eslint-disable-next-line no-control-regex
	const text = raw.replace(/\u0000/g, '')
	if (restype === RESTYPE_JSON) return JSON.parse(text)
	return Object.fromEntries(new URLSearchParams(text))
}

/**
 * Query a game server, without any caching.
 * @param {{ ip: string, port: number }} target
 * @param {string} topic Already normalized
 * @param {number} timeoutMs
 */
export async function queryServer({ ip, port }, topic, timeoutMs) {
	const { reqtype, restype } = topicScheme(ip)
	const wireTopic = reqtype === REQTYPE_JSONTOPIC
		? JSON.stringify({ query: topic, auth: 'anonymous', source: 'spacestation13.com' })
		: topic
	// string, number or null; rejects on connection errors and timeouts
	const raw = await sendTopic(ip, port, wireTopic, timeoutMs)
	return parseTopicResponse(raw, restype)
}
