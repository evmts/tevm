[**@tevm/actions**](../README.md)

# tevmDeal

Set an account's native balance or an ERC-20 holder's balance.

| Parameters | Result |
| --- | --- |
| `{ address, amount }` | The `anvil_setBalance` RPC result |
| `{ address, amount, erc20, slot? }` | `{ address, amount, erc20, slot }` with the verified storage key |

Pass amounts as `bigint` in the asset's smallest unit. Omit `slot` to discover the ERC-20 balance word, pass a hex storage key, or pass a numeric Solidity mapping base slot. The token's total supply stays the same.

The balance must occupy a full 256-bit word. Supplying a slot cannot override this check for packed balances.

ERC-20 slot discovery uses temporary `eth_call` overrides when available. When the backend rejects overrides, discovery uses snapshots. Keep exclusive access to the client and node throughout the deal when snapshot probing is possible. Serialize writes to the affected token slot through verification.
