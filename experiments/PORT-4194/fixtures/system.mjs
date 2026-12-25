import { encodeFunctionData, getContractAddress } from 'viem'

export const CHAIN_ID = 31_337
export const DEPLOYER = '0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266'
export const USER = '0x70997970c51812dc3a010c7d01b50e0d17dc79c8'
/** Order in which a person could deploy these contracts with ordinary transactions. */
export const DEPLOY_ORDER = ['Registry', 'FeeOracle', 'Token', 'Bridge', 'VaultLogic', 'Vault']

/**
 * The fixture system. Addresses default to the ones ordinary CREATE transactions from DEPLOYER produce, so a
 * real deployment is byte-for-byte ground truth. Pass `at` to place the system elsewhere.
 */
export const fixtureSystem = (artifacts, at = (i) => getContractAddress({ from: DEPLOYER, nonce: BigInt(i) })) => {
	const address = Object.fromEntries(DEPLOY_ORDER.map((name, i) => [name, at(i)]))
	const init = encodeFunctionData({ abi: artifacts.VaultLogic.abi, functionName: 'initialize', args: [USER, 5_000n] })
	const of = (name, args, artifact = name) => ({ address: address[name], ...artifacts[artifact], args })
	return {
		chainId: CHAIN_ID,
		deployer: DEPLOYER,
		// Deliberately listed dependents first. The compiler has to find the order.
		contracts: {
			Vault: of('Vault', [address.VaultLogic, init], 'Proxy'),
			Bridge: of('Bridge', [address.Registry, address.Token]),
			Token: of('Token', ['A system token whose name does not fit in one storage slot', 'SYS', address.Bridge, USER, 1_000n]),
			FeeOracle: of('FeeOracle', [address.Registry, 250n]),
			Registry: of('Registry', [address.Bridge, address.FeeOracle]),
			VaultLogic: of('VaultLogic', []),
		},
	}
}

/** Place contracts at 0x4200…, the convention rollups use for predeploys. */
export const rollupAddress = (i) => `0x42${(i + 1).toString(16).padStart(38, '0')}`
