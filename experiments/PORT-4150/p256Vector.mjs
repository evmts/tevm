/**
 * Valid P-256 ECDSA tuple `hash | r | s | x | y` for the `0x100` precompile (EIP-7951 / RIP-7212).
 * Signed once by `node:crypto` over the UTF-8 message `PORT-4150 p256 probe`; the key was discarded.
 * `chainRules.test.mjs` re-verifies it with `node:crypto`.
 */
export const P256_VECTOR = [
	'8eae9cb1f735714c24d8902febf6728b634c41066cf11b9545607b685db04525',
	'268711dffb193ce53cd990317ac4f229672f0b1f3a1ea176a2e9cf1494eee99e',
	'a2fe437d461f83a9074c33e8b404bf472361cbe9dccab5ae4aa27840f78a33c1',
	'e63870a9b8bf0c35493fcdfa4cb2fcd64214a6eecb2ee6566731da597100531b',
	'eb1ada6bdeb90656a39a136991acf26a32c8c545366f50428ef94ebab6065fb4',
].join('')
