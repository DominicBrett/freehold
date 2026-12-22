import { Color, Vector4 } from 'three';

// Conditions shared by every shader in the scene. The board owns the values
// and each material keeps a reference, so one change reaches all of them.
export const air = {
  time: { value: 0 },
  // How much snow has settled, from a clear summer day (0) to a full drift (1).
  snow: { value: 0 },
  // Brightness of the Christmas lights.
  lights: { value: 0 },
  // How far the light has faded. Windows and lanterns glow as it rises.
  night: { value: 0 },
  // Colours of the sky overhead and at the horizon, and the glow around the sun.
  zenith: { value: new Color() },
  skyline: { value: new Color() },
  sunGlow: { value: new Color() },
  // Firework bursts lighting the scene: position and strength, then colour.
  flash: { value: Array.from({ length: 3 }, () => new Vector4()) },
  flashTint: { value: Array.from({ length: 3 }, () => new Color(0, 0, 0)) },
};

// Steady sea breeze with slow gusts. The same function drives the cloth on
// the GPU and anything the CPU carries along with it.
export const gust = (t) => 0.78 + 0.16 * Math.sin(t * 0.61) + 0.09 * Math.sin(t * 1.37 + 1.4);
export const WIND = { x: 0.86, z: 0.51 };
