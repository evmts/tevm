[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / ZevmEngineEvents

# Type Alias: ZevmEngineEvents

> **ZevmEngineEvents** = `object`

Events emitted on `ZevmEngine.events`, mapped to their listener arguments.
Listeners are observers: an error thrown by one is delivered to `error` listeners
and never changes the result of the RPC request that triggered it.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="block"></a> `block` | \[`block`: [`JsonValue`](JsonValue.md)\] | A newly observed block, as returned by `eth_getBlockByNumber`. The first listener records the head before queued requests run. Polling compares heights after each dispatch, so replacements at the same height within one raw batch are invisible. |
| <a id="close"></a> `close` | \[\] | The engine closed. Listeners are removed after this event. |
| <a id="consolelog"></a> `consoleLog` | \[`event`: [`ConsoleLogEvent`](ConsoleLogEvent.md)\] | A decoded Hardhat `console.log` call. Requires the `consoleLog` option. |
| <a id="error"></a> `error` | \[`error`: `unknown`\] | Observer work failed after a request was dispatched: a listener or `consoleLog` handler threw, the console log drain failed, or a block fetch failed. Dropped when there is no `error` listener. |
| <a id="request"></a> `request` | \[`request`: [`EngineRequest`](EngineRequest.md)\] | A `request()` call is about to be dispatched. |
| <a id="response"></a> `response` | \[`response`: `object`\] | A `request()` call succeeded. |
