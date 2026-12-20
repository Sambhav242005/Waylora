import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

export const art = `${import.meta.env.BASE_URL}waylore-art/`;

function optional<T>(resource: Promise<T>, warning: string) {
  return resource.catch(() => {
    console.warn(warning);
    return undefined;
  });
}

// Start during map generation so the first shader pass can include the sky
// and village materials. A slow or missing file never blocks entering a world.
export function loadVistaAssets() {
  const models = new GLTFLoader();
  const skies = new HDRLoader();
  const prop = (name: string) => optional(models.loadAsync(`${art}${name}.gltf`), `Village prop unavailable: ${name}`);
  return {
    environment: optional(skies.loadAsync(`${art}twilight.hdr`), "Using the ambient sky."),
    lantern: prop("wooden_lantern_01"),
    cask: prop("wine_barrel_01"),
    gate: optional(models.loadAsync(`${art}gate.gltf`), "Castle door unavailable. Using timber gates."),
    mountains: optional(skies.loadAsync(`${art}alps.hdr`), "Using the open horizon.")
  };
}

export type VistaAssets = ReturnType<typeof loadVistaAssets>;
