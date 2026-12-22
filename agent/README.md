# @madreir/react-native-pulse

The development agent for [Pulse RN](https://denbka.github.io/react-native-pulse-site/). Measure startup, JS heap usage and frame rate in a development session. Inspect renders, requests, errors, state changes and storage operations. Includes TypeScript declarations and has no runtime dependencies.

## Connect your app

1. [Download Pulse RN](https://github.com/denbka/react-native-pulse/releases/latest) and open the desktop app.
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

Start the agent once. Use either the npm package or the standalone agent from **Connect app**. The Hermes debugger works independently of the agent.

## Choose a recording mode

- `light` collects startup, available JS samples, request metadata and errors.
- `inspect` adds renders, request and response bodies, state values and JS delays.
- `profile` adds timing details for component updates.

The device picker follows the latest recording for each device. Set `device` to a recognizable name. If two devices share a name, pass a different stable `deviceId` on each, such as a locally generated random string. Avoid hardware identifiers. An idle agent sends a small heartbeat. Calling `await pulse.stop()` also marks it disconnected.

For HTTP debugging with light mode, set `bodies: true` and repeat the request. Pulse captures supported fetch and XHR headers and small text or JSON payloads. Binary and oversized bodies are omitted. Inspect a failed request in Errors to see the response when available. JavaScript errors include their messages and available stacks.

With `pulse.redux` installed as middleware, Errors includes synchronous exceptions from downstream middleware and reducers, Redux Toolkit rejected actions and actions flagged with `error: true` or an Error object. The Redux error entry contains the action type and available error message and stack. It omits the action payload. Dispatch keeps its original result or exception. Use `errors: false` to disable automatic error reporting.

Use only development builds and test data. Session data is stored locally in an unencrypted SQLite database. Automatic masking does not catch every secret. Disable bodies with `bodies: false` and state values with `stateValues: false`.

[Agent settings](https://denbka.github.io/react-native-pulse-site/docs/agent/) · [State managers](https://denbka.github.io/react-native-pulse-site/docs/state/) · [Storage](https://denbka.github.io/react-native-pulse-site/docs/storage/) · [Source](https://github.com/denbka/react-native-pulse/tree/main/agent)
