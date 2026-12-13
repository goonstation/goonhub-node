import { HubClient, illegalWords, adultWords } from './generated/private.js'

/** Whether a hub client was bundled (see scripts/prepare-private.js). */
export const hasHubClient = !!HubClient

function decodeQueryParam(p) {
	p = p.replace(/%ff%16/g, '')
	return decodeURIComponent(p.replace(/\+/g, ' '))
}

/**
 * Parse the hub's list of live games.
 * @param {string} data The raw hub reply
 * @param {object} [words]
 * @param {string[]} [words.illegal] Entries whose status contains one are dropped
 * @param {string[]} [words.adult] Entries whose status contains one get meta.adult
 */
export function parseHubData(data, { illegal = illegalWords, adult = adultWords } = {}) {
	const decoded = decodeURIComponent(data)
	const primarySplit = decoded.split(';worlds=')
	if (primarySplit.length < 2) return []
	const servers = []

	for (const server of primarySplit[1].split('&')) {
		const pieces = server.split(';')
		if (pieces.length < 4) continue
		const id = pieces[0].split('=')[1]
		const urlId = pieces[1].split('=')[1]
		let status = pieces[2].split('=')[1]
		const players = parseInt(pieces[3].split('=')[1])

		try {
			status = decodeQueryParam(status)
		} catch {
			console.log('[hub] Error decoding status', status)
			continue
		}
		if (!status) continue
		if (illegal.some(w => status.includes(w))) continue

		const entry = { id, urlId, players, status, meta: {} }
		if (adult.some(w => status.includes(w))) entry.meta.adult = true
		servers.push(entry)
	}
	return servers
}

/**
 * Ask the BYOND hub for all live SS13 games.
 * @param {number} timeoutMs
 * @returns {Promise<object[]>}
 */
export function fetchHubData(timeoutMs) {
	if (!HubClient) return Promise.reject(new Error('No hub client bundled'))

	return new Promise((resolve, reject) => {
		const client = new HubClient()
		const timer = setTimeout(() => {
			client.server.destroy()
			reject(new Error('Hub connection timeout'))
		}, timeoutMs)

		client.server.on?.('error', err => {
			clearTimeout(timer)
			reject(err)
		})
		client.once('connect', () => {
			// We're a client on 513.1542, give us a hub key
			client.send_0xdb(513, 1542)
			// We're a client on 513 and windows (1). Just log this for the sake of it
			client.send_0x7b(513, 1)
			// Get all live games for 8266 (ss13)
			client.send_0xea(8266, 0, 'live')
			client.once('reply', data => {
				clearTimeout(timer)
				client.server.destroy()
				try {
					resolve(parseHubData(data))
				} catch (e) {
					reject(e)
				}
			})
		})
	})
}
