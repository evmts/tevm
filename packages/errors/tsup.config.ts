import { createTsUpOptions } from '@tevm/tsupconfig'
export default createTsUpOptions({
	entry: ['src/index.ts', 'src/ethereum/BaseError.js'],
	// Share the constructor so instanceof works across the two entry points.
	splitting: true,
})
