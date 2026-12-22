"use strict";
// This optional entry point is only imported by apps using Reanimated.
const {
  useSharedValue,
  useFrameCallback,
  runOnJS,
} = require("react-native-reanimated");
const { useCallback } = require("react");

exports.PulseUIFrames = function PulseUIFrames({ pulse }) {
  const started = useSharedValue(-1);
  const frames = useSharedValue(0);
  const report = pulse.uiFps;
  const measure = useCallback(
    ({ timestamp }) => {
      "worklet";
      const elapsed = timestamp - started.value;
      if (started.value < 0 || elapsed < 0 || elapsed >= 5000) {
        started.value = timestamp;
        frames.value = 0;
        return;
      }
      if (!elapsed) return;
      frames.value += 1;
      if (elapsed >= 1000) {
        runOnJS(report)((1000 * frames.value) / elapsed);
        started.value = timestamp;
        frames.value = 0;
      }
    },
    [started, frames, report],
  );
  useFrameCallback(measure);
  return null;
};
