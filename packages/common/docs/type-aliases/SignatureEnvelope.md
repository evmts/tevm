[**@tevm/common**](../README.md)

***

[@tevm/common](../globals.md) / SignatureEnvelope

# Type Alias: SignatureEnvelope\<bigintType, numberType\>

> **SignatureEnvelope**\<`bigintType`, `numberType`\> = `EnvelopeOneOf`\<`Secp256k1`\<`bigintType`, `numberType`\> \| `P256`\<`bigintType`, `numberType`\> \| `WebAuthn`\<`bigintType`, `numberType`\> \| `Keychain`\<`bigintType`, `numberType`\>, `SignatureEnvelopeKey`\> \| `EnvelopeOneOf`\<`Configurable`\<`bigintType`, `numberType`\>, `SignatureEnvelopeKey`\>

Represents a signature envelope that can contain different signature types.

Tempo transactions support multiple signature types, each with different wire formats:

- **secp256k1** (no type prefix, 65 bytes): Standard Ethereum ECDSA signature. The sender
  address is recovered via `ecrecover`. Base transaction cost: 21,000 gas.

- **p256** (type `0x01`, 130 bytes): P256/secp256r1 curve signature for passkey accounts.
  Includes embedded public key (64 bytes) and prehash flag. Enables native WebCrypto
  key support. Additional gas cost: +5,000 gas over secp256k1.

- **webAuthn** (type `0x02`, 129-2049 bytes): WebAuthn signature with authenticator data
  and clientDataJSON. Enables browser passkey authentication. The signature is also
  charged as calldata (16 gas/non-zero byte, 4 gas/zero byte).

- **keychain** (type `0x03` V1, `0x04` V2): Access key signature that wraps an inner signature
  (secp256k1, p256, or webAuthn). Format: type byte + user_address (20 bytes) + inner signature.
  V2 binds the signature to the user account via `keccak256(0x04 || sigHash || userAddress)`.
  The protocol validates the access key authorization via the AccountKeychain precompile.

- **configurable** (type `0x05`): Configurable account signature carrying the account address,
  its complete current configuration, and primitive owner approvals over the version-bound digest.

[Signature Types Specification](https://docs.tempo.xyz/protocol/transactions/spec-tempo-transaction#signature-types)

## Type Parameters

| Type Parameter | Default type |
| ------ | ------ |
| <a id="type-parameter-biginttype"></a> `bigintType` | `bigint` |
| <a id="type-parameter-numbertype"></a> `numberType` | `number` |
