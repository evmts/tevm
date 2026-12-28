[**@tevm/node**](../README.md)

***

[@tevm/node](../globals.md) / EngineEventEmitter

# Type Alias: EngineEventEmitter\<Events\>

> **EngineEventEmitter**\<`Events`\> = `object`

Typed, zero-dependency event emitter. It has no `node:events` dependency, so the engine
bundles for browsers and WASM hosts. `Events` maps each event name to its listener arguments.
A throwing listener never stops later listeners and never throws out of `emit`.

## Type Parameters

| Type Parameter |
| ------ |
| <a id="type-parameter-events"></a> `Events` *extends* `object` |

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="emit"></a> `emit` | \<`E`\>(`event`, ...`args`) => `boolean` | Invoke the listeners of `event` in registration order. Returns whether any listener existed. |
| <a id="listenercount"></a> `listenerCount` | (`event`) => `number` | Number of listeners registered for `event`. |
| <a id="off"></a> `off` | \<`E`\>(`event`, `listener`) => `EngineEventEmitter`\<`Events`\> | Remove the most recently added registration of `listener`. |
| <a id="on"></a> `on` | \<`E`\>(`event`, `listener`) => `EngineEventEmitter`\<`Events`\> | Add a listener. Adding the same function twice registers it twice. |
| <a id="once"></a> `once` | \<`E`\>(`event`, `listener`) => `EngineEventEmitter`\<`Events`\> | Add a listener that is removed before its first invocation. |
| <a id="removealllisteners"></a> `removeAllListeners` | (`event?`) => `EngineEventEmitter`\<`Events`\> | Remove every listener of `event`, or of all events when omitted. |
| <a id="removelistener"></a> `removeListener` | \<`E`\>(`event`, `listener`) => `EngineEventEmitter`\<`Events`\> | Alias of `off`. |
