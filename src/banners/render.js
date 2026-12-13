import atlas from './atlas-data.js'
import { encodePng } from './png.js'

function base64ToBytes(b64) {
	const bin = atob(b64)
	const bytes = new Uint8Array(bin.length)
	for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
	return bytes
}

let decoded = null
/** Decode the atlas once per isolate, on first use. */
function getAtlas() {
	if (decoded) return decoded
	const base = {}
	for (const [key, img] of Object.entries(atlas.base)) {
		base[key] = { width: img.width, height: img.height, rgb: base64ToBytes(img.rgb) }
	}
	const fonts = {}
	for (const [key, font] of Object.entries(atlas.fonts)) {
		fonts[key] = { ...font, masks: base64ToBytes(font.masks) }
	}
	decoded = { base, fonts }
	return decoded
}

function hexToRgb(hex) {
	const n = parseInt(hex.slice(1), 16)
	return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]
}

/**
 * Draw text onto an RGB image, like canvas fillText with a left/alphabetic
 * baseline. Characters missing from the font are skipped.
 */
export function drawText(image, font, text, x, y, color) {
	const [r, g, b] = hexToRgb(color)
	const { width, height, rgb } = image
	const phases = atlas.phases
	let pen = x
	let prev = null

	for (const ch of text) {
		const glyph = font.glyphs[ch]
		if (!glyph) continue
		if (prev) pen += font.kerning[prev + ch] || 0
		prev = ch

		let px = Math.floor(pen)
		let phase = Math.round((pen - px) * phases)
		if (phase === phases) {
			px += 1
			phase = 0
		}
		const placement = glyph.phases[phase]
		if (placement) {
			const [ox, oy, w, h, offset] = placement
			for (let gy = 0; gy < h; gy++) {
				const iy = y + oy + gy
				if (iy < 0 || iy >= height) continue
				for (let gx = 0; gx < w; gx++) {
					const ix = px + ox + gx
					if (ix < 0 || ix >= width) continue
					const a = font.masks[offset + gy * w + gx]
					if (!a) continue
					const i = (iy * width + ix) * 3
					rgb[i] = (r * a + rgb[i] * (255 - a) + 127) / 255
					rgb[i + 1] = (g * a + rgb[i + 1] * (255 - a) + 127) / 255
					rgb[i + 2] = (b * a + rgb[i + 2] * (255 - a) + 127) / 255
				}
			}
		}
		pen += glyph.advance
	}
}

/** The status line shown on a banner. */
export function bannerText(online, players) {
	if (!online) return 'ERROR COMMUNICATING WITH SERVER.'
	if (parseInt(players) === 1) return 'Currently Playing, there is 1 player.'
	return `Currently Playing, there are ${players} players.`
}

/**
 * Render a server banner.
 * @param {object} options
 * @param {string} options.name Banner name, [A-Za-z0-9]{1,7}
 * @param {boolean} options.online
 * @param {number|string} [options.players]
 * @returns {Promise<Uint8Array>} PNG bytes
 */
export async function renderBanner({ name, online, players }) {
	const { base, fonts } = getAtlas()
	const src = online ? base.on : base.off
	const image = { width: src.width, height: src.height, rgb: src.rgb.slice() }

	drawText(image, fonts.name, name, 7, 21, online ? '#1b606f' : '#7f3524')
	drawText(image, fonts.text, bannerText(online, players), 125, 19, '#ffffff')

	return encodePng(image.rgb, image.width, image.height)
}
