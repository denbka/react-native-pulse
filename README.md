# Pulse RN

**Find out what slows down your React Native app.**

Run the same flow on two builds. Compare them side by side, then follow re-renders, network requests, and state changes on a single timeline.

Pulse RN runs locally on macOS, Windows, and Linux. No account required.

[**Download Pulse RN**](https://github.com/denbka/react-native-pulse/releases/latest) · [Documentation](https://denbka.github.io/react-native-pulse-site/docs/) · [Website](https://denbka.github.io/react-native-pulse-site/)

![Pulse RN comparing startup time, memory, FPS, screen load times, and re-renders across two demo builds](docs/comparison.png)

## Connect a React Native app

Install the [development agent](https://www.npmjs.com/package/@madreir/react-native-pulse) in your app.

```sh
npm install -D @madreir/react-native-pulse
```

In the entry file, start it once before registering your root component.

```js
if (__DEV__) {
  require('@madreir/react-native-pulse').start({ mode: 'light', build: 'dev' })
}
```

Open Pulse RN. For Android with ADB, run `adb reverse tcp:7391 tcp:7391`. Use **Connect app** for the standalone setup. You can use the Hermes debugger without installing the agent.

The inspector starts with empty views. The first accepted batch opens a live recording. After 15 seconds without events, the live view returns to **No app connected**. Saved recordings stay in **Sessions**. Select A or B to review one, then choose **Follow live** to resume automatic selection.

## Key features

- **Choose visible screens** in **Inspector → Settings** or use the sliders next to the Pulse RN logo. Hide entire views or individual Keychain and Keystore tabs. Settings are saved on this device. Hiding a screen leaves recording unchanged. Use **Show all** to restore the default layout.
- [**Debug Hermes**](https://denbka.github.io/react-native-pulse-site/docs/debugger/) — attach to a running Metro target, set breakpoints in source files, step through JavaScript and inspect variables. No agent required.
- [**Compare builds**](https://denbka.github.io/react-native-pulse-site/docs/compare/) — spot changes in startup time, memory usage, FPS, and screen transitions.
- [**Debug re-renders**](https://denbka.github.io/react-native-pulse-site/docs/renders/) — see which components updated and which props, hooks, or context changed.
- [**Inspect network traffic**](https://denbka.github.io/react-native-pulse-site/docs/network/) — explore requests, responses, and errors.
- [**Track state**](https://denbka.github.io/react-native-pulse-site/docs/state/) — follow updates in Redux, Zustand, MobX, and more.
- [**Inspect storage**](https://denbka.github.io/react-native-pulse-site/docs/storage/) — see reads and writes across multiple storage libraries in one place.
- [**Automate checks**](https://denbka.github.io/react-native-pulse-site/docs/automation/) — set performance budgets and catch regressions in CI.
