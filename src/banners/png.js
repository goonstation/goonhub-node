const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
	let c = n
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
	CRC_TABLE[n] = c >>> 0
}

function crc32(bytes) {
	let c = 0xffffffff
	for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
	return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
	const out = new Uint8Array(12 + data.length)
	const view = new DataView(out.buffer)
	view.setUint32(0, data.length)
	for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
	out.set(data, 8)
	view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
	return out
}

async function deflate(bytes) {
	const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
	return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * Encode 8-bit RGB pixels as a PNG.
 * @param {Uint8Array} rgb width * height * 3 bytes
 * @param {number} width
 * @param {number} height
 * @returns {Promise<Uint8Array>}
 */
export async function encodePng(rgb, width, height) {
	const header = new Uint8Array(13)
	const view = new DataView(header.buffer)
	view.setUint32(0, width)
	view.setUint32(4, height)
	header[8] = 8 // bit depth
	header[9] = 2 // colour type: RGB
	// compression, filter and interlace are all 0

	// Each row starts with a filter byte. Use the "Sub" filter (1), which
	// compresses well for flat banner backgrounds
	const stride = width * 3
	const raw = new Uint8Array((stride + 1) * height)
	for (let y = 0; y < height; y++) {
		const row = y * stride
		const out = y * (stride + 1)
		raw[out] = 1
		for (let x = 0; x < stride; x++) {
			const left = x >= 3 ? rgb[row + x - 3] : 0
			raw[out + 1 + x] = (rgb[row + x] - left) & 0xff
		}
	}

	const parts = [
		new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', header),
		chunk('IDAT', await deflate(raw)),
		chunk('IEND', new Uint8Array(0)),
	]
	const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
	let at = 0
	for (const p of parts) {
		png.set(p, at)
		at += p.length
	}
	return png
}
