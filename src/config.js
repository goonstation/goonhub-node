/** Origins allowed to call the API from a browser in production. */
export const CORS_ORIGINS = [
	'https://goonhub.com',
	'https://staging.goonhub.com',
	'https://tomato.goonhub.com',
	'https://spacestation13.com',
	'https://wiki.ss13.co',
]

/**
 * Banners that get high traffic, so the cron job renders them ahead of time.
 */
export const PREGEN_BANNERS = [
	// { name: 'GOONDEV', ip: 'goondev.goonhub.com', port: 26900 },
	{ name: 'GOON1', ip: 'goon1.goonhub.com', port: 26100 },
	{ name: 'GOON2', ip: 'goon2.goonhub.com', port: 26200 },
	{ name: 'GOON3RP', ip: 'goon3.goonhub.com', port: 26300 },
	{ name: 'GOON4RP', ip: 'goon4.goonhub.com', port: 26400 },
]

/**
 * Servers whose status gets high traffic, so the cron job keeps it cached.
 */
export const PREWARM_STATUS_SERVERS = [
	// { ip: 'goondev.goonhub.com', port: 26900 },
	{ ip: 'goon1.goonhub.com', port: 26100 },
	// { ip: 'goon2.goonhub.com', port: 26200 },
	{ ip: 'goon3.goonhub.com', port: 26300 },
	{ ip: 'goon4.goonhub.com', port: 26400 },
	{ ip: 'goon5.goonhub.com', port: 26500 },
]

export const REQTYPE_RAWTOPIC = 1
export const REQTYPE_JSONTOPIC = 2
export const RESTYPE_URLLIST = 1
export const RESTYPE_JSON = 2

/** Servers that speak a JSON variant of the topic protocol. */
export const JSON_TOPIC_SERVERS = {
	'sage.beestation13.com': { reqtype: REQTYPE_JSONTOPIC, restype: RESTYPE_JSON },
	'acacia.beestation13.com': { reqtype: REQTYPE_JSONTOPIC, restype: RESTYPE_JSON },
	'game.austation.net': { reqtype: REQTYPE_JSONTOPIC, restype: RESTYPE_JSON },
	'byond.paradisestation.org': { reqtype: REQTYPE_RAWTOPIC, restype: RESTYPE_JSON },
}

/** Seconds a game server response (or failure) stays cached. */
export const DEFAULT_CACHE_SECONDS = 60

/** Seconds a rendered on-demand banner stays cached. */
export const BANNER_CACHE_SECONDS = 60
