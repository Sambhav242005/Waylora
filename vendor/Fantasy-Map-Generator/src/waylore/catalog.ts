import {
  ACESFilmicToneMapping,
  Color,
  DirectionalLight,
  HemisphereLight,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer
} from "three";
import { Animal, Models } from "./beasts";
import { FORMS, SPECIES, type Species } from "./bestiary";
import { BEAST_SCALE, METRES_PER_TILE } from "./scale";

// Reuse a single small renderer for the field guide. The six plates are
// drawn once, then only an open inspection view needs to animate.
class Studio {
  readonly models = new Models();
  readonly renderer = new WebGLRenderer({ alpha: true, antialias: true });
  private readonly scene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.05, 20);
  private current?: Animal;
  private selected?: Species;
  constructor() {
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    const sun = new DirectionalLight(new Color("#ffdeaa"), 3.43);
    sun.position.set(-3, 4, 4);
    const rim = new DirectionalLight(new Color("#a3dbff"), 5.1);
    rim.position.set(2, 1, -4);
    const edge = new DirectionalLight(new Color("#f39c67"), 2.44);
    edge.position.set(4, 2, 0);
    this.scene.add(new HemisphereLight("#e8ebff", "#c4afa7", 1.61), sun, rim, edge);
  }
  paint(target: HTMLCanvasElement, type: Species, angle: number, time = 0, demo = false) {
    const model = this.models.get(type),
      bounds = model.geometry.boundingBox!;
    if (type !== this.selected) {
      this.current?.dispose();
      this.current = new Animal(model);
      this.scene.add(this.current.mesh);
      this.selected = type;
    }
    const animal = this.current!;
    const dims = bounds.getSize(new Vector3());
    const center = bounds.getCenter(new Vector3());
    const aspect = target.width / target.height;
    const scale =
      Math.max(dims.y * 1.16, ((demo ? Math.hypot(dims.x, dims.z) : Math.max(dims.x, dims.z)) * 1.06) / aspect) * 0.5;
    Object.assign(this.camera, { top: scale, bottom: -scale, left: -scale * aspect, right: scale * aspect });
    this.camera.position.set(0, 0.916, 6);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateProjectionMatrix();
    const spin = (time * 1.13) % 4;
    const charge = demo && spin > 2.2 && spin <= 3 ? (spin - 2.2) / 0.8 : 0;
    const bite = demo && spin > 3 && spin < 3.59 ? Math.sin((Math.PI * (spin - 3)) / 0.59) : 0;
    animal.pose(type, time, time * 4, 0, bite, charge);
    animal.mesh.rotation.y = angle;
    animal.mesh.position.copy(center).negate().applyQuaternion(animal.mesh.quaternion);
    if (this.renderer.domElement.width !== target.width || this.renderer.domElement.height !== target.height)
      this.renderer.setSize(target.width, target.height, false);
    this.renderer.render(this.scene, this.camera);
    const ctx = target.getContext("2d")!;
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(this.renderer.domElement, 0, 0);
  }
}

const angleFor = (type: Species) => (type === "wing" ? 0.22 : type === "maul" ? 0.59 : type === "hart" ? 0.714 : 1.077);
let studio: Studio | undefined;
let frame = 0;
let ready = false;
export function hideBestiary() {
  cancelAnimationFrame(frame);
}
export function showBestiary(container: HTMLElement) {
  hideBestiary();
  if (ready) {
    thumbnails(container);
    container.querySelector<HTMLElement>(".plates")!.hidden = false;
    container.querySelector<HTMLElement>(".study")!.hidden = true;
    return;
  }
  ready = true;
  const plates = document.createElement("div");
  plates.className = "plates";
  const study = document.createElement("div");
  study.className = "study";
  study.hidden = true;
  container.append(plates, study);
  const inspect = (type: Species) => {
    hideBestiary();
    plates.hidden = true;
    study.hidden = false;
    const info = FORMS[type];
    const close = document.createElement("button");
    close.textContent = "‹ All creatures";
    close.className = "secondary";
    close.onclick = () => {
      hideBestiary();
      study.hidden = true;
      plates.hidden = false;
      plates.querySelector<HTMLButtonElement>(`[data-kind="${type}"]`)?.focus();
    };
    const title = document.createElement("h3");
    title.textContent = info.name;
    const text = document.createElement("p");
    text.textContent = info.lore;
    const viewer = document.createElement("canvas");
    viewer.width = 1120;
    viewer.height = 544;
    viewer.setAttribute("aria-label", `${info.name} performing its attack`);
    const angle = document.createElement("input");
    angle.type = "range";
    angle.min = "-180";
    angle.max = "180";
    angle.step = "1";
    angle.value = String(Math.round((angleFor(type) * 180) / Math.PI));
    angle.setAttribute("aria-label", `Rotate ${info.name}`);
    const rotate = document.createElement("label");
    rotate.textContent = "Rotate";
    rotate.append(angle);
    const size = document.createElement("small");
    const meters =
      studio!.models.get(type).geometry.boundingBox!.getSize(new Vector3()).y * BEAST_SCALE * METRES_PER_TILE;
    size.textContent = `${meters.toFixed(1)} m tall · ${info.maxHp} base HP`;
    study.replaceChildren(close, title, size, viewer, rotate, text);
    close.focus({ preventScroll: true });
    const start = performance.now();
    const motion = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = () => {
      studio!.paint(
        viewer,
        type,
        (Number(angle.value) * Math.PI) / 180,
        motion ? (performance.now() - start) / 1000 : 0,
        true
      );
      if (motion) frame = requestAnimationFrame(draw);
    };
    if (!motion) angle.oninput = draw;
    draw();
  };
  try {
    studio = new Studio();
  } catch {
    /* Text descriptions remain usable with the overhead camera. */
  }
  for (const type of SPECIES) {
    const entry = document.createElement(studio ? "button" : "div");
    entry.dataset.kind = type;
    const title = document.createElement("strong");
    title.textContent = FORMS[type].name;
    if (studio) {
      const plate = document.createElement("canvas");
      plate.width = 440;
      plate.height = 280;
      plate.setAttribute("aria-hidden", "true");
      studio.paint(plate, type, angleFor(type));
      entry.append(plate);
      entry.title = `Inspect ${FORMS[type].name}`;
      entry.onclick = () => inspect(type);
    }
    entry.append(title);
    if (!studio) entry.append(FORMS[type].lore);
    plates.append(entry);
  }
  thumbnails(plates);
}
function thumbnails(plates: HTMLElement) {
  for (const thumb of document.querySelectorAll<HTMLCanvasElement>("#creature-list [data-species]")) {
    const plate = plates.querySelector<HTMLCanvasElement>(`[data-kind="${thumb.dataset.species}"] canvas`);
    if (!plate) continue;
    thumb.width = 220;
    thumb.height = 140;
    thumb.getContext("2d")?.drawImage(plate, 0, 0, 220, 140);
  }
}
