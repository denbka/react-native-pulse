# @madreir/react-native-pulse

Connect a React Native development build to [Pulse RN](https://madreir.github.io/react-native-pulse-site/), a local debugger and performance profiler for macOS, Windows and Linux. This JavaScript agent includes TypeScript declarations and has no runtime dependencies.

- [Trace component re-renders](https://madreir.github.io/react-native-pulse-site/docs/renders/) to changes in props, state and hooks.
- [Inspect network requests](https://madreir.github.io/react-native-pulse-site/docs/network/) from fetch and XMLHttpRequest, WebSocket messages and errors.
- [Track startup time](https://madreir.github.io/react-native-pulse-site/docs/overview/), [JS heap usage and FPS](https://madreir.github.io/react-native-pulse-site/docs/memory/).
- Inspect [Redux and Zustand stores](https://madreir.github.io/react-native-pulse-site/docs/state/) alongside [AsyncStorage and MMKV operations](https://madreir.github.io/react-native-pulse-site/docs/storage/).

For breakpoints and stepping through JavaScript, the [Hermes debugger](https://madreir.github.io/react-native-pulse-site/docs/debugger/) connects directly to Metro without this package.

## Connect your app

1. [Download Pulse RN](https://github.com/madreir/react-native-pulse/releases/latest) and open the desktop app.
2. Install the agent in your React Native project.

```sh
npm install --save-dev @madreir/react-native-pulse
```

3. Create `inspector.ts` next to your entry file.

```ts
import type { Agent } from '@madreir/react-native-pulse'

export const pulse: Agent | undefined = __DEV__
  ? require('@madreir/react-native-pulse').start()
  : undefined
```

4. Put `import './inspector'` first in your entry file. On Android, use **Connect app → Check Android devices → Forward port** in Pulse RN 0.7.0 or later. For manual setup with ADB, check `adb reverse --list` and run `adb reverse --no-rebind tcp:7391 tcp:7391` if the default port is free. Reload once and choose the device at the top of Pulse RN.

**Connected** means the agent is reachable. **Events received** means Pulse has data for this session. Use **Recording** next to the correct app and device to set up a source while waiting for the first event.

Start the agent once. In 0.7.0, `start()` uses Light by default. Update the desktop app and the agent together, then reload your development build. By default the first event schedules a batch after 75 ms. Use `interval` to tune this delay (minimum 40 ms). Open Timeline to select the event types you want to see. Filters leave recording unchanged. Use either the npm package or the standalone agent from **Connect app**.

## Choose a recording mode

Click **Light** next to the live device to open **Recording**. Choose a preset, adjust the switches and click **Apply**. Wait for the agent to confirm. Changes affect future events in the same session. To undo the change, choose **Use app defaults**.

| Preset | What it records |
| --- | --- |
| Light (default) | Startup, JS FPS and available heap samples, HTTP(S) metadata, errors and action names from connected adapters |
| Inspect | Light plus renders, request and response bodies, state change values and JS delays |
| Profile | Inspect plus component costs and reference changes |

WebSocket is opt-in in every preset. Enable it before opening a new socket. To narrow a recording, enter comma-separated names (`App, *Screen, Cart*`), URL fragments to skip (case insensitive) or live state paths (`Redux.ui.theme, Cart.items.#.name`). Leave state paths empty to see all available values, including nested fields. Select a whole branch with `Redux.cart.**` or an individual leaf with `Redux.cart.total`. Use `*` for one segment and `#` for a numeric index. Restricting paths turns off state values in Timeline. Empty desktop filters keep the app's own limits.

Recording control requires a matching agent and desktop, `__DEV__ === true` and HTTP on `127.0.0.1` or `localhost`. With older versions use `start({ mode: 'light' })` and reload after edits. To keep control in the app, set `desktop: false`. App options supply initial values. Explicit capture switches set to `false`, a required `httpOnly: true` and app filters stay in force. Only the app can allow fetch mocks with `allowMocks: true`.

**Remember** saves preferences on the computer for this app and device. An existing RNDeviceInfo native module can supply the bundle ID, build and device label. No extra dependency is required. If the ID is unavailable, the settings last one session unless you pass `appId` (e.g. `com.example.shop`). Uncheck **Remember** and apply, or reset, to remove saved preferences. On reload the agent starts with the app defaults until it receives the saved settings.

With two live devices sharing the same app ID, use **Recording → Copy from another device** on the receiving device. Pulse copies the confirmed switches, mode and desktop filters into the draft. Review them before choosing **Apply**. Application rules and the Remember setting stay with each device.

Use **Export JSON** to save the current draft. On another device, choose **Import JSON**, check the switches and filters, then **Apply**. The file contains the preset, switches and filter text. Check that text before sharing. App identifiers, event data, permission rules and the Remember choice stay local.

If an app already uses MMKV, you can reuse a dedicated installation alias across reloads. Pass `deviceId: { store: new MMKV({ id: 'pulse-dev' }), key: 'id' }` in `start`. The agent uses that one key for the opaque label. It never enumerates the store. A plain string works too.

The device picker follows the latest recording for each device. Set `device` to a recognizable name. If two devices share a name, pass a different stable `deviceId` on each, such as a locally generated random string. Avoid hardware identifiers. An idle agent sends a small heartbeat. After seven seconds without contact the next heartbeat check restores app defaults until Pulse reconnects. Calling `await pulse.stop()` also marks it disconnected.

If the local desktop is unavailable, the managed development agent slows its connection checks to one every three heartbeat ticks (about 3.75 seconds with the JS thread running). It retains the first automatic startup measurement when available and counts skipped or unconfirmed events. It discards queued details, including request bodies. Once Pulse is back, wait for the connection and repeat the action. A lost acknowledgement can also count as a missed delivery. Use the counter to spot gaps in the recording.

For HTTP debugging in Light, enable **HTTP and socket bodies** and repeat the request. Pulse captures supported fetch and XHR headers and small text or JSON payloads. Binary and oversized bodies are omitted. Inspect a failed request in Timeline to see the response when available. JavaScript errors include their messages and available stacks.

With `pulse.redux` installed as middleware, Timeline includes synchronous exceptions from downstream middleware and reducers, Redux Toolkit rejected actions and actions flagged with `error: true` or an Error object. The Redux error entry contains the action type and available error message and stack. It omits the action payload. Dispatch keeps its original result or exception. Use `errors: false` to disable automatic error reporting.

**Use only development builds and test data.** The agent sends recorded values without masking tokens, cookies or passwords. Pulse RN stores recordings locally in an unencrypted SQLite database. Review HAR files and copied cURL commands before sharing them.

Set `bodies: false` and `stateValues: false` to omit bodies and state change values from history. URLs, headers and error messages can still contain credentials in every mode. Use `ignoreURL` to skip specific requests or `filter` to exclude events.

[Agent settings](https://madreir.github.io/react-native-pulse-site/docs/agent/) · [State managers](https://madreir.github.io/react-native-pulse-site/docs/state/) · [Storage](https://madreir.github.io/react-native-pulse-site/docs/storage/) · [Source](https://github.com/madreir/react-native-pulse/tree/main/agent)

## Live desktop trees

Open **State** to inspect connected Redux, Zustand and other stores. Use `pulse.scope('Cart')` to distinguish instances. For custom stores register `pulse.inspectState('Cart', () => store.getState())`. For MobX, pass a snapshot reader as the second argument to `pulse.mobx(spy, () => toJS(store))`.

**State** and **Storage** expand the available branches. Live trees require `__DEV__` and a local HTTP loopback connection. The desktop receives unredacted data in memory. Use test data only. Live snapshots stay out of SQLite and exports.

Large trees load in pages. Select **Next page** to continue a list, enter a zero-based array index and select **Go to index**, or select **Open value** for a very long string or a deeply nested object. Search covers the loaded page. **Back** reads the current data again. A changing list may have different entries at the same indexes.

Use `liveState: false` or `liveStorage: false` to block the corresponding tree, and `dangerAccess: false` to block live Keychain and Keystore values. Restrict state leaves with `statePaths: ['Redux.ui.theme', 'Cart.items.#.name']`. An empty app list blocks all state readers. The legacy `allowStatePath(path)` predicate runs before visiting each property. For an app-owned storage view, supply `previewEntries: () => ({theme: readTheme()})` to the storage adapter. This replaces automatic enumeration. Only return test data.

For multiple allowed fields under the same prefix you can use `statePaths: { 'Redux.ui': ['theme', 'locale'], 'Cart.items.#': ['name'] }`. If you only need a live projection of a store, call `pulse?.inspectStorage('Preferences', () => ({theme: readTheme()}))`. The agent only invokes this callback while the corresponding tree is requested. It does not wrap any methods.

### Find a Redux slice

The project installer starts the agent. Connect your store once where you call `configureStore`. For a project installed from Pulse, import `{ pulse }` from the generated `pulse-rn/index` using the path relative to the store. Keep your existing middleware and append the adapter.

```ts
middleware: (getDefault) => {
  const defaults = getDefault()
  return pulse ? defaults.concat(pulse.redux) : defaults
}
```

Reload the development build. State can now read the store before you dispatch an action. For TanStack Query, call `pulse?.query(queryClient)` once next to the client’s creation.

With `pulse.redux`, **State** lists the slices in the current root reducer. Search by slice name or by a shared field, even when a branch is collapsed. In this development build all available branches open immediately. The desktop renders the visible part of long trees, and search covers the entire loaded page. **Collapse slices** switches to summaries. **Expand slices** reopens the branches. The agent shares the snapshot budget across Redux slices so that one large array leaves room for later slices. Use **Next page** on the list you need or jump directly to an array index. If Pulse filters are active, click **Edit paths**, clear the paths and apply to see everything the app shares.

If you just need the current tree, open **Recording → State**, turn off **Actions in Timeline**, keep **Live state tree** on and apply. The Redux middleware stops reading the store on every action. Redux and Zustand skip comparisons until you enable history again. Automatic errors have a separate switch.

When your app uses `statePaths`, you can separately allow the names of the other Redux slices. Add `reduxSliceNames: true` to the same `start` call. For example, `start({ reduxSliceNames: true, statePaths: ['Redux.ui.theme'] })` shares the theme and lists the other slice names with **Values hidden by the app**. Choose this only for non-sensitive root keys. A custom `allowStatePath` predicate and desktop filters can still narrow the list. An empty app list keeps all readers off. No option is needed for an unrestricted store.

### Connect MMKV and persistence adapters

Choose the line for your storage. Use the same development build for the SDK and the desktop. Register each ordinary storage instance once. One shared MMKV covers all Redux Persist keys, custom prefixes and ordinary entries in that instance.

```ts
const detach = pulse?.persist(mmkv)
pulse?.persist(otherMMKV, { name: 'Preferences' })
pulse?.persist(persistConfig)
pulse?.persist(useCart.persist.getOptions())
pulse?.persist(AsyncStorage, { name: 'Cache' })
pulse?.persist(storage, { keys: ['theme', 'locale'] })
pulse?.persist(cache, {
  name: 'Cart',
  keys: () => cache.listKeys(),
  read: key => cache.read(key),
})
```

Open **Storage**. Choose an instance and use **Search all keys** to filter before reading up to 128 values per page. Values are always visible in this view. The search below the tree covers visible keys and values on this page. `persist` never wraps methods or adds events to Timeline. Call `detach?.()` to unregister.

In this development build **Auto** keeps strings exactly as stored, including spaces, quotes and nested JSON. Choose **JSON** on a key or group to inspect the decoded tree and Redux Persist fields. **Next page** continues a long string. JSON decoding requires an updated agent and desktop. To force a particular reader, choose **Stored text** for MMKV or **Original value** for a generic adapter. For MMKV you can also request **Number**, **Boolean** or **Bytes** for one key. Only the methods offered by the instance appear. MMKV may return identical data for empty text and `false`. Pulse shows both possibilities. Choose the type used by your app to write the value. **Back** restores your key filter.

To read a group, type part of a key such as `price.` into **Search all keys**, choose **Number** beside the field and press **Filter**. This reads matching keys with the chosen method on each page. An empty field applies the choice to the whole instance. **Auto** is a best effort. MMKV can return a short string for a number or a number for text. Select the type you wrote when comparing values.

A Redux Persist config uses `storage`, `key` and `keyPrefix` (default `persist:`). A Zustand persist config uses `storage` and `name`. Adapters may return promises. If the store cannot list its keys, pass a config or `keys`. For a custom encoding, supply `read`. Use a secure adapter for protected storage.

### Inspect storage values

Ordinary `storage` and `observeStorage` instances with `getAllKeys` and a supported reader use the same paged view as `persist`. Register an instance only once. `inspectStorage` shows the values returned by your callback. Strings stay as supplied and actual objects open as trees. Use test data.

Open **Storage → Keychain** on iOS or **Storage → Keystore** on Android. Every value observed through `storage` or `observeStorage` in this session appears beside its key as soon as the app reads or writes it. Pulse displays strings literally, including whitespace and JSON. When the window loses focus, Pulse hides the values until you return. Use test data and check your screen before sharing it.

```ts
const settings = pulse?.observeStorage(SecureStore, {
  name: 'Test preferences',
  area: 'secure', // Keychain on iOS, Keystore on Android
}) ?? SecureStore
await settings.getItemAsync('theme')
```

Use a unique name per library. Ordinary stores with `getAllKeys` and a supported reader can show existing entries. Without `browse`, the tree for protected storage and libraries without enumeration follows keys read or written through the wrapper during this session. The agent never requests system credentials on its own. The `values` and `showNames` settings apply only to recorded operations.

### Read a protected app entry

If your development app already has a storage adapter exposing `getAllKeys()` and `getItem(key)`, register it once. Use test data and preserve the adapter’s own device and user access checks. Each provider needs a distinct label.

```ts
pulse?.storage(appStore, {
  name: 'Test preferences',
  area: 'secure',
  browse: true,
})
```

With `browse: true` the adapter lists keys, including entries saved before connection. Select a key to read just that entry through the app. Select it again to close it. **Refresh** updates the list. Changing the selection, refreshing or leaving the window discards the selected value. Inspector reads and values stay out of Timeline. The separate system snapshot contains metadata only.

## Find slow JavaScript functions

Run a Hermes development build with Metro and enable **JS delays** in **Recording**. Inspect and Profile enable this timer by default.

1. In **Memory & FPS → JS event loop delays**, turn on **Auto CPU profiling** and select the Metro target running this session. Sampling starts after Pulse verifies the session. It adds overhead and is off by default.
2. Reproduce the delay. Pulse samples continuously while enabled so it can inspect the code running before the timer fired. For delays from 50 ms to under 5 seconds, click the CPU percentage to see up to five functions and their call stacks. The percentage is the share of samples in the delayed part of the interval. Pauses, idle time and gaps between profiles can limit what the samples explain.
3. Click a linked function to open its line in **Debugger**. Pulse uses the Metro source map when available and falls back to the generated bundle. Native frames may only have a name.

Turn the switch off to stop recording. You can still follow links while the same app is connected. Pulse keeps the last 100 results in this window until you change sessions or disconnect. They stay out of SQLite and exports.

## Frame rates

**Memory & FPS** shows JS requestAnimationFrame callbacks per second and heap samples when available. For a separate UI callback rate in an app already using Reanimated 3 with its Babel plugin, render this once under your root in development.

```tsx
const Frames = __DEV__ ? require('@madreir/react-native-pulse/reanimated').PulseUIFrames : null
// Inside the root component
{Frames && pulse ? <Frames pulse={pulse} /> : null}
```

The optional component reports one aggregate per second to `pulse.uiFps(rate)`. Unmount it to stop. A native plugin can supply the same metric. These rates reflect callback timing. Compositor statistics and DevTools sampling windows can differ. The core agent requires no additional dependencies.
