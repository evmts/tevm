import {
	tevmCall,
	tevmContract,
	tevmDeal,
	tevmDeploy,
	tevmDumpState,
	tevmGetAccount,
	tevmLoadState,
	tevmMine,
	tevmSetAccount,
	tevmSimulate,
} from '@tevm/actions'

/** Extend any local or remote viem client with native TEVM RPC helpers. */
export function tevmViemExtension() {
	/** @param {import('viem').Client} client */
	return (client) => {
		const transport = /** @type {{ tevm?: import('@tevm/actions').RpcClient } | undefined} */ (client.transport)
		const rpc = /** @type {import('@tevm/actions').RpcClient} */ (transport?.tevm ?? client)
		const tevm = {
			/** @param {import('@tevm/actions').CallParams} params */
			call: (params) => tevmCall(rpc, params),
			contract: /** @type {import('@tevm/actions').BoundTevmContract} */ ((params) => tevmContract(rpc, params)),
			/** @param {import('@tevm/actions').DeployParams} params */
			deploy: (params) => tevmDeploy(rpc, params),
			/** @param {import('@tevm/actions').GetAccountParams} params */
			getAccount: (params) => tevmGetAccount(rpc, params),
			/** @param {import('@tevm/actions').SetAccountParams} params */
			setAccount: (params) => tevmSetAccount(rpc, params),
			/** @param {import('@tevm/actions').MineParams} [params] */
			mine: (params) => tevmMine(rpc, params),
			dumpState: () => tevmDumpState(rpc),
			/** @param {import('viem').Hex} state */
			loadState: (state) => tevmLoadState(rpc, state),
			deal: /** @type {import('@tevm/actions').BoundTevmDeal} */ ((params) => tevmDeal(rpc, params)),
			/** @param {import('@tevm/actions').SimulateParams} params */
			simulate: (params) => tevmSimulate(rpc, params),
		}
		return {
			tevm,
			tevmCall: tevm.call,
			tevmContract: tevm.contract,
			tevmDeploy: tevm.deploy,
			tevmGetAccount: tevm.getAccount,
			tevmSetAccount: tevm.setAccount,
			tevmMine: tevm.mine,
			tevmDumpState: tevm.dumpState,
			tevmLoadState: tevm.loadState,
			tevmDeal: tevm.deal,
			tevmSimulate: tevm.simulate,
		}
	}
}
