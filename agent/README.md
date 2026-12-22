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
  ? require('@madreir/react-native-pulse').start({
      mode: 'light',
      build: 'dev',
      device: 'iOS Simulator',
    })
  : undefined
```

4. Put `import './inspector'` first in your entry file. Use your own device name and build label. For Android with ADB, run `adb reverse tcp:7391 tcp:7391`. Reload your app and choose the device at the top of Pulse RN.

Start the agent once. By default the first event schedules a batch after 75 ms. Use `interval` to tune this delay (minimum 40 ms). Open Timeline to select the event types you want to see. Filters leave recording unchanged. Use either the npm package or the standalone agent from **Connect app**.

## Choose a recording mode

- `light` collects startup, available JS samples, request metadata and errors.
- `inspect` adds renders, request and response bodies, state values and JS delays.
- `profile` adds timing details for component updates.

The device picker follows the latest recording for each device. Set `device` to a recognizable name. If two devices share a name, pass a different stable `deviceId` on each, such as a locally generated random string. Avoid hardware identifiers. An idle agent sends a small heartbeat. Calling `await pulse.stop()` also marks it disconnected.

For HTTP debugging with light mode, set `bodies: true` and repeat the request. Pulse captures supported fetch and XHR headers and small text or JSON payloads. Binary and oversized bodies are omitted. Inspect a failed request in Timeline to see the response when available. JavaScript errors include their messages and available stacks.

With `pulse.redux` installed as middleware, Timeline includes synchronous exceptions from downstream middleware and reducers, Redux Toolkit rejected actions and actions flagged with `error: true` or an Error object. The Redux error entry contains the action type and available error message and stack. It omits the action payload. Dispatch keeps its original result or exception. Use `errors: false` to disable automatic error reporting.

**Use only development builds and test data.** The agent sends recorded values without masking tokens, cookies or passwords. Pulse RN stores recordings locally in an unencrypted SQLite database. Review HAR files and copied cURL commands before sharing them.

Set `bodies: false` and `stateValues: false` to omit bodies and state change values from history. URLs, headers and error messages can still contain credentials in every mode. Use `ignoreURL` to skip specific requests or `filter` to exclude events.

[Agent settings](https://madreir.github.io/react-native-pulse-site/docs/agent/) · [State managers](https://madreir.github.io/react-native-pulse-site/docs/state/) · [Storage](https://madreir.github.io/react-native-pulse-site/docs/storage/) · [Source](https://github.com/madreir/react-native-pulse/tree/main/agent)

## Live desktop trees

Open **State** to inspect connected Redux, Zustand and other stores. Use `pulse.scope('Cart')` to distinguish instances. For custom stores register `pulse.inspectState('Cart', () => store.getState())`. For MobX, pass a snapshot reader as the second argument to `pulse.mobx(spy, () => toJS(store))`.

Update the agent and desktop app together. **State** and **Storage** open with every branch expanded in all recording modes. Live trees require `__DEV__` and a local HTTP loopback connection. The desktop receives unredacted data in memory. Use test data only. Live snapshots stay out of SQLite and exports.

**Storage** expands JSON objects and arrays inside stored strings. Click the stars to reveal one value. Click it again to hide it. Values hide when they change or the window loses focus.

```ts
const settings = pulse?.observeStorage(SecureStore, {
  name: 'Test preferences',
  area: Platform.OS === 'ios' ? 'keychain' : 'keystore',
}) ?? SecureStore
await settings.getItemAsync('theme')
```

Use a unique name per library. Ordinary stores with `getAllKeys` and a supported reader can show existing entries. For Keychain, Keystore and libraries without enumeration, the tree follows keys read or written through the wrapper during this session. The agent never requests system credentials on its own. The `values` and `showNames` settings apply only to recorded operations.

## Find slow JavaScript functions

Update the desktop app and agent together. Run a Hermes development build with Metro and enable the agent's JS timer using `thread: true` or the default settings of `inspect` or `profile` mode.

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
