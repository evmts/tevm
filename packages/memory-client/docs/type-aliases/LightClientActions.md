[**@tevm/memory-client**](../README.md)

***

[@tevm/memory-client](../globals.md) / LightClientActions

# Type Alias: LightClientActions

> **LightClientActions** = `object`

TEVM actions attached to a light client.

## Properties

| Property | Type | Description |
| ------ | ------ | ------ |
| <a id="tevmclose"></a> `tevmClose` | () => `Promise`\<`void`\> | Close the engine and the light client. An in-flight first sync is aborted. |
| <a id="tevmlightstatus"></a> `tevmLightStatus` | () => `Promise`\<`ZevmLightStatus`\> | Return the light client's current sync status. |
| <a id="tevmlightsync"></a> `tevmLightSync` | () => `Promise`\<`ZevmLightStatus`\> | Advance to the latest verified consensus header and return the new status. |
| <a id="tevmready"></a> `tevmReady` | () => `Promise`\<`void`\> | Resolve once the light client is created and, with `autoSync`, has finished its first sync. |
