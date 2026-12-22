# @madreir/react-native-pulse

The development agent for [Pulse RN](https://madreir.github.io/react-native-pulse-site/). Measure startup, JS heap usage and frame rate in a development session. Inspect renders, requests, errors, state changes and storage operations. Includes TypeScript declarations and has no runtime dependencies.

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

Start the agent once. By default the first event schedules a batch after 75 ms. Use `interval` to tune this delay (minimum 40 ms). Open Timeline to select the event types you want to see. Filters leave recording unchanged. Use either the npm package or the standalone agent from **Connect app**. The Hermes debugger works independently of the agent.

## Choose a recording mode

- `light` collects startup, available JS samples, request metadata and errors.
- `inspect` adds renders, request and response bodies, state values and JS delays.
- `profile` adds timing details for component updates.

The device picker follows the latest recording for each device. Set `device` to a recognizable name. If two devices share a name, pass a different stable `deviceId` on each, such as a locally generated random string. Avoid hardware identifiers. An idle agent sends a small heartbeat. Calling `await pulse.stop()` also marks it disconnected.

For HTTP debugging with light mode, set `bodies: true` and repeat the request. Pulse captures supported fetch and XHR headers and small text or JSON payloads. Binary and oversized bodies are omitted. Inspect a failed request in Timeline to see the response when available. JavaScript errors include their messages and available stacks.

With `pulse.redux` installed as middleware, Timeline includes synchronous exceptions from downstream middleware and reducers, Redux Toolkit rejected actions and actions flagged with `error: true` or an Error object. The Redux error entry contains the action type and available error message and stack. It omits the action payload. Dispatch keeps its original result or exception. Use `errors: false` to disable automatic error reporting.

Use only development builds and test data. Session data is stored locally in an unencrypted SQLite database. Automatic masking does not catch every secret. Disable bodies with `bodies: false` and state values with `stateValues: false`.

[Agent settings](https://madreir.github.io/react-native-pulse-site/docs/agent/) · [State managers](https://madreir.github.io/react-native-pulse-site/docs/state/) · [Storage](https://madreir.github.io/react-native-pulse-site/docs/storage/) · [Source](https://github.com/madreir/react-native-pulse/tree/main/agent)

## Live desktop trees

Open **State** to inspect connected Redux, Zustand and other stores. Use `pulse.scope('Cart')` to distinguish instances. For custom stores register `pulse.inspectState('Cart', () => store.getState())`. For MobX, pass a snapshot reader as the second argument to `pulse.mobx(spy, () => toJS(store))`. The desktop asks for expanded branches in local development builds only. This works in light mode. Explicit `stateValues: false` also disables live values unless you enable `liveState: true`. Use `allowStatePath: ([store, key]) => key === 'theme'` to restrict branches.

**Storage** tracks up to 256 observed keys per ordinary library. Set `values: true` to record ordinary values in history as well, or supply `previewEntries` for a current in-memory view. For secure areas, set `dangerAccess: true` on start and provide a per-library development reader. Use only non-secret test data.

```ts
pulse?.storage(testLibrary, {
  name: 'Test preferences', area: 'keychain',
  previewEntries: async () => ({ theme: await testLibrary.getItem('theme') }),
})
```

Reveal entries in the desktop app. They hide on blur or after 60 seconds. Live snapshots stay out of SQLite and exports. The agent does not enumerate system credentials. Pass a unique name per provider. The preview requires `__DEV__` and an HTTP loopback endpoint. Masking is best effort. Never connect production data.

## Frame rates

**Memory & FPS** shows JS requestAnimationFrame callbacks per second and heap samples when available. For a separate UI callback rate in an app already using Reanimated 3 with its Babel plugin, render this once under your root in development.

```tsx
const Frames = __DEV__ ? require('@madreir/react-native-pulse/reanimated').PulseUIFrames : null
// Inside the root component
{Frames && pulse ? <Frames pulse={pulse} /> : null}
```

The optional component reports one aggregate per second to `pulse.uiFps(rate)`. Unmount it to stop. A native plugin can supply the same metric. These rates reflect callback timing. Compositor statistics and DevTools sampling windows can differ. The core agent requires no additional dependencies.
