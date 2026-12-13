import { startFakeByondServer } from './fake-byond-server.js'

export default async function () {
	const server = await startFakeByondServer()
	return () => new Promise(resolve => server.close(resolve))
}
