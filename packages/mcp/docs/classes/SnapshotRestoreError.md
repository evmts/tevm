[**@tevm/mcp**](../README.md)

***

[@tevm/mcp](../globals.md) / SnapshotRestoreError

# Class: SnapshotRestoreError

Reports that a snapshot could not be restored, so session state may have leaked.
When the snapshotted work had already failed, that failure is kept as `cause` and named in the message.

## Example

```js
import { SnapshotRestoreError } from '@tevm/mcp'

const cause = new Error('Call failed')
const error = new SnapshotRestoreError('0x2', { reason: 'Snapshot evicted', workError: cause })
if (error.cause !== cause) throw error
```

## Extends

- `Error`

## Constructors

### Constructor

> **new SnapshotRestoreError**(`snapshotId`, `details?`): `SnapshotRestoreError`

#### Parameters

| Parameter | Type | Description |
| ------ | ------ | ------ |
| `snapshotId` | `string` | Snapshot that failed to restore. |
| `details?` | \{ `reason?`: `string`; `workError?`: `unknown`; \} | Revert failure reason and the work's own error. |
| `details.reason?` | `string` | - |
| `details.workError?` | `unknown` | - |

#### Returns

`SnapshotRestoreError`

#### Overrides

`Error.constructor`

## Properties

| Property | Type | Description | Inherited from |
| ------ | ------ | ------ | ------ |
| <a id="meta"></a> `meta` | `object` | Structured diagnostic details matching TEVM error conventions. | - |
| `meta.reason?` | `string` | - | - |
| `meta.snapshotId` | `string` | - | - |
| <a id="name"></a> `name` | `string` | - | `Error.name` |
| <a id="reason"></a> `reason` | `string` \| `undefined` | Optional reason reported by the revert failure. | - |
| <a id="snapshotid"></a> `snapshotId` | `string` | Snapshot that failed to restore. | - |
