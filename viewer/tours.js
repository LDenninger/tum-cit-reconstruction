// Positions and sight lines in Blender metres. Keep these functions independent
// of the render loop so a complete cycle can be sampled and checked offline.
const tau = 2 * Math.PI;
const { sin, cos } = Math;
export const periods = [0, 64, 23, 22, 26];

function magistrale(a) {
  // A narrow figure eight. Both passes meet between the slide runs.
  const x = 3 + 43 * cos(a);
  const y = -9.05 - 0.023 * x + (1.53 + 0.85 * cos(a)) * sin(2 * a);
  const z = 2.26 + 0.26 * cos(a) + 0.21 * sin(2 * a);
  // Smooth the heading through the ends independently of the tight path
  // curvature. At each turn the camera looks across the hall.
  const u = Math.max(-1, Math.min(1, sin(a) / 0.53));
  const yaw = Math.PI / 2 + (Math.PI / 2) * u * (1.5 - 0.5 * u * u) - 0.055 + 0.064 * sin(2 * a);
  const pitch = 0.13 + 0.052 * sin(a) ** 2;
  return { eye: [x, y, z], look: [x + 12 * cos(yaw), y + 12 * sin(yaw), z + 12 * Math.tan(pitch)] };
}

// The shorter paths follow the dolly shots in the original film. Gentle
// sideways motion separates the outward and return legs.
const tracks = {
  2: [
    [-17.08, -9.21, 13.75],
    [-13.6, -4.06, 14.23],
    [4.11, -7.35, 1.35],
    [5.8, -7.02, -0.2],
    [-0.65, 0.4, 0.19],
  ],
  3: [
    [-74.24, -30.2, 4.33],
    [-74.67, -25.39, 5.06],
    [-81.34, -19.67, 4.28],
    [-82.47, -20.47, 3.3],
    [0.58, 0.05, 0.22],
  ],
  4: [
    [75.37, -6.55, 1.75],
    [83.86, -4.22, 1.36],
    [95.1, 1.88, -0.65],
    [95.34, 2.21, -0.57],
    [-0.22, 0.7, 0.14],
  ],
};
export function sampleTour(i, seconds) {
  const phase = (tau * (seconds % periods[i])) / periods[i];
  if (i === 1) return magistrale(phase + 0.62);
  const [start, end, near, far, offset] = tracks[i];
  const a = phase + 0.32,
    t = (1 - cos(a)) / 2;
  return {
    eye: start.map((v, k) => v + (end[k] - v) * t + offset[k] * sin(a)),
    look: near.map((v, k) => v + (far[k] - v) * t - offset[k] * sin(a)),
  };
}
