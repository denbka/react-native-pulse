# Pulse RN

**Pulse RN is a local React Native debugger and performance profiler for macOS, Windows and Linux.**

Step through JavaScript in Hermes, find out why a component re-rendered and inspect HTTP requests alongside Redux and Zustand actions. Track startup time, memory and FPS in the same session. Pulse RN processes events locally with Rust and SQLite. No account required.

[**Download Pulse RN**](https://github.com/madreir/react-native-pulse/releases/latest) · [Documentation](https://madreir.github.io/react-native-pulse-site/docs/) · [Website](https://madreir.github.io/react-native-pulse-site/)

![Timeline with requests, errors, state and storage events from a test app](docs/network.png)

## Connect a React Native app

**Use test data only.** Pulse RN records values without masking passwords, tokens or cookies. Even in light mode, URLs, headers and errors can contain credentials. Review recordings, HAR files and copied cURL commands before sharing them.

**Upgrading to 0.8.0** · Update Pulse RN and the agent together, then reload the development build once. State opens the available Redux branches. Storage shows the original text by default. Keychain and Keystore show values the app has shared immediately, so check the window before sharing your screen.

### Install from the desktop app

1. Open **Connect app → Project → Choose entry file** and pick the JS or TS file Metro loads, usually `index.js`.
2. Check the preview and click **Install agent**. Pulse appends one development-only line and adds four local JS and type files under `pulse-rn/` next to the entry file. There is no npm install. The project gets its own ID for saved recording profiles.
3. [Connect the device](#connect-the-device) and reload once. Wait for **Events received** on your device, then select **Open session** or **Recording**.

Select the same entry again to update the agent or port, or to **Remove agent**. Check any imports you added first. Pulse stops if generated files have changed. It leaves package manifests, lockfiles and saved sessions alone. Import the running instance with `import { pulse } from './pulse-rn/index'` next to your entry file.

### Manual installation

Use this path for existing integrations, custom startup order, app-owned data restrictions or a framework entry inside `node_modules`.

```sh
npm install -D @madreir/react-native-pulse@0.8.0
```

Alternatively, use **Connect app → Standalone** and substitute `./pulse-rn` for the package name below.

In the entry file, start it once before registering your root component.

```js
const pulse = __DEV__ ? require('@madreir/react-native-pulse').start() : undefined
```

### Connect the device

The iOS Simulator connects directly. A physical iPhone needs a tunnel to the computer’s loopback interface. On Android, install Android SDK Platform-Tools and start an emulator or enable USB debugging.

Choose **Connect app → Check Android devices**. Pick the model and transport number and click **Forward port**. Pulse checks the port shown in the window, keeps existing routes and verifies the result. A ready port only confirms the route. Reload the development app once and wait for **Connected**.

For manual setup on one device, check `adb reverse --list` and, if the default port is free, run `adb reverse --no-rebind tcp:7391 tcp:7391`. Substitute your port if needed. With several devices, use `adb devices -l` and put `-t 3` after `adb` in both commands, replacing `3` with the target transport number. You can use the Hermes debugger without installing the agent.

In **Connect app**, **Connected** confirms the agent can reach Pulse. **Events received** confirms a stored measurement or app event. **Only skipped events reported** means you should repeat the action. While waiting, **Open State** can take you straight to a live store if enabled. To start a recording, perform an action in the app or choose a source in **Recording**. If the device is missing, expand **Still waiting?** to check the entry file, development build and port.

For a project with an existing agent, skip installation. Choose **Recording** next to its device and build, or select the live device and click **Light** at the top. In **Recording**, choose **Inspect** for request bodies and re-renders or **Profile** for component timing and references. Click **Apply**, wait for the agent to confirm, then repeat the action. The same session keeps recording. When a panel shows an inactive source, **Set up recording** opens the editor with that source selected for review. You can also change individual switches, [narrow the recording](agent/README.md#choose-a-recording-mode) or restore the app defaults.

Open **Integrations** before connecting to find an example for navigation, a store, storage or UI frames. Use the existing `pulse` instance. When the app connects, select a device at the top. **Connected** means the app agent is reachable. Each reload replaces the device’s live recording. The agent sends a heartbeat when idle. After seven seconds without contact, the inspector shows **Disconnected** and clears the live data. Older agents have a 15-second timeout. Saved recordings stay in **Sessions**. Select a recording to review it, then choose **Follow live** to resume automatic selection.

You can open Pulse after the app starts. The local development agent reconnects on its own and keeps the first startup measurement when sampling is enabled. Check Timeline for skipped events, then repeat the action you want to inspect.

The desktop installer generates a project ID. For manual setups, Pulse distinguishes apps on the same device by bundle ID when RNDeviceInfo is available, or by an explicit `appId`. Select **Remember** to reuse a recording profile for this app and device. In **Settings → Saved recording profiles**, reset one profile even when the app is closed. Existing sessions stay in place.

To repeat a test on a second device running the same app, open **Recording → Copy from another device** on the receiving device. Pick the other live device, review the draft and click **Apply**. The first device keeps its own settings. For devices used at different times, use **Export JSON** and **Import JSON**.

### Updating from builds signed before the repository rename

Install [the current desktop release](https://github.com/madreir/react-native-pulse/releases/latest) once. Older versions pin a different GitHub Actions identity and will reject updates signed under the new account. The application identifier and local data folder are unchanged.

## Language

Open **Inspector → Settings → Language** to follow the system or choose English, Russian or German. Pulse saves this setting locally. Captured requests, logs, source code and variable names keep their original text.

## Key features

- **Choose visible screens** in **Inspector → Settings** or use the sliders next to the Pulse RN logo. Hide entire views or individual Keychain and Keystore tabs. Settings are saved on this device. Hiding a screen leaves recording unchanged. Use **Show all** to restore the default layout.
- [**Debug Hermes**](https://madreir.github.io/react-native-pulse-site/docs/debugger/) — attach to a running Metro target, set breakpoints in source files, step through JavaScript and inspect variables. No agent required.
- [**Inspect re-renders**](https://madreir.github.io/react-native-pulse-site/docs/renders/) — trace component updates to changed props, state and hooks.
- **Profile your app** — inspect startup, memory and screen timings in Overview. **Memory & FPS** separates the latest JS rate from the session average and shows an [optional UI rate with Reanimated](agent/README.md#frame-rates).
- [**Inspect network traffic**](https://madreir.github.io/react-native-pulse-site/docs/network/) — search up to 5,000 requests per session. Rust returns short previews for the visible rows and a buffer. Select a request for headers and bodies or export all retained requests to HAR.
- **Timeline** — use checkboxes to combine requests, errors, state changes, storage operations and render commits in timestamp order. Click a row for details. Scroll through retained Timeline events and render commits continuously. Use the fields below a table to include or hide matching entries. Filter by event type and time, render phase, HTTP method, library or WebSocket direction.
- **Inspect failures** — show or hide Network, Local JS, Redux, Console, Promise and Native independently. Open an error in Timeline for messages, available stacks and related HTTP responses. To record bodies in Light, enable **HTTP and socket bodies** in Recording and repeat the request with test data.
- [**Track state**](https://madreir.github.io/react-native-pulse-site/docs/state/) — inspect Redux and Zustand values in any mode. Redux opens with all permitted fields expanded. Collapse slices to see up to two current values per row. Search includes loaded fields outside the viewport. Use `Redux.cart.**` in Recording for the entire cart slice. **Edit paths** opens an active recording filter. Apps with restricted fields can [share slice names separately](agent/README.md#find-a-redux-slice). Actions appear in Timeline.
- [**Inspect storage**](https://madreir.github.io/react-native-pulse-site/docs/storage/) — connect an existing MMKV instance with `pulse?.persist(mmkv)` or pass a Redux Persist config with `pulse?.persist(persistConfig)`. Ordinary values open as stored. Filter keys before reading a page, or choose **JSON** to inspect nested fields. Choose a type for one MMKV key or all matches. [Configure live trees](docs/storage.md).
- **Keychain and Keystore** — see original test values as soon as the app reads or writes them through a registered wrapper. To read a previously saved entry, select its key in the [app adapter](docs/storage.md#значения-keychain-и-keystore) list. The system snapshot contains metadata only.
- [**Automate checks**](https://madreir.github.io/react-native-pulse-site/docs/automation/) — check absolute performance budgets in CI.
- [**Connect an MCP client**](https://madreir.github.io/react-native-pulse-site/docs/mcp/) — query local recordings from your editor with the Pulse RN MCP server.

The documentation is also available as a [Markdown index for AI assistants](https://madreir.github.io/react-native-pulse-site/llms.txt) and [all guides in one file](https://madreir.github.io/react-native-pulse-site/llms-full.txt).
