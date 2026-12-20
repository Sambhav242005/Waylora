// A tile is still one cell in the saved world, regardless of the camera.
export const FOOT_ZOOM = 3;
export const FOOT_DISTANCE = 14 / FOOT_ZOOM;
export const FOOT_PIXELS = 9 * FOOT_ZOOM;
// Physical dimensions are in metres. Map cells and existing save IDs stay fixed.
export const METRES_PER_TILE = 5;
export const METRE = 1 / METRES_PER_TILE;
export const TRAVELLER_SCALE = 1.34 * METRE;
export const BEAST_SCALE = 2.5 * METRE;
export const FOLLOW_DISTANCE = 9.4 * METRE;
export const stride = (distance: number) => distance * ((Math.PI * 2) / (2.9 * METRE));

export function worldMotion(forward: number, right: number, bearing: number) {
  const angle = (bearing * Math.PI) / 2;
  // Cardinal input must stay exact when following a one-cell road.
  const cardinal = Number.isInteger(bearing);
  const cos = cardinal ? Math.round(Math.cos(angle)) : Math.cos(angle),
    sin = cardinal ? Math.round(Math.sin(angle)) : Math.sin(angle);
  return { forwards: forward * cos + right * sin, sideways: right * cos - forward * sin };
}

export function cameraRig(distance: number) {
  return {
    elevation: distance * (0.57 + Math.max(0, distance - 14) * 0.03),
    focus: Math.min(1.915, distance * (1.915 / 14))
  };
}

// Keep the line from the traveller to the camera above intervening terrain.
export function clearSlope(distance: number, focus: number, elevation: number, rise: (offset: number) => number) {
  let lift = 0;
  const samples = Math.ceil(distance * 4);
  for (let n = 1; n <= samples; n++) {
    const t = n / samples;
    const obstruction = rise(t * distance) + 0.22 - (focus + (elevation - focus) * t);
    lift = Math.max(lift, obstruction / t);
  }
  return Math.min(lift, distance * 1.15);
}

// Ease the short turn across the +/- pi boundary rather than spinning a full circle.
export function face(previous: number, target: number, dt: number) {
  const diff = target - previous;
  return previous + Math.atan2(Math.sin(diff), Math.cos(diff)) * (1 - Math.exp(-23 * dt));
}
