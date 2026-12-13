/**
 * A tiny stand-in for a BYOND game server, used by the tests.
 *
 * Topics it understands:
 *   ?status           replies "players=5&mode=secret"
 *   ?slow             replies after 500 ms
 *   ?hang             never replies
 *   ?count&topic=X    replies "count=N", how many times topic ?X was received
 */
import net from 'node:net'

export const FAKE_BYOND_PORT = 47123

function reply(socket, text) {
	const body = Buffer.concat([Buffer.from([0x06]), Buffer.from(text), Buffer.from([0])])
	const header = Buffer.alloc(4)
	header.writeUInt16BE(0x0083, 0)
	header.writeUInt16BE(body.length, 2)
	socket.end(Buffer.concat([header, body]))
}

export function startFakeByondServer(port = FAKE_BYOND_PORT) {
	const counts = new Map()
	const server = net.createServer(socket => {
		let buffer = Buffer.alloc(0)
		socket.on('error', () => {})
		socket.on('data', data => {
			buffer = Buffer.concat([buffer, data])
			if (buffer.length < 4) return
			const length = buffer.readUInt16BE(2)
			if (buffer.length < 4 + length) return
			// Skip header(4) and padding(5), drop the null terminator
			const topic = buffer.subarray(9, 4 + length - 1).toString()
			counts.set(topic, (counts.get(topic) || 0) + 1)

			if (topic === '?status') return reply(socket, 'players=5&mode=secret')
			if (topic === '?slow') return setTimeout(() => reply(socket, 'slow=done'), 500)
			if (topic === '?hang') return
			if (topic.startsWith('?count&')) {
				const target = new URLSearchParams(topic.slice(1)).get('topic')
				return reply(socket, `count=${counts.get('?' + target) || 0}`)
			}
			reply(socket, `echo=${encodeURIComponent(topic)}`)
		})
	})
	return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve(server)))
}
