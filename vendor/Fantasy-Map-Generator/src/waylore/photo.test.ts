import { expect, it, vi } from "vitest";
import { PhotoMode } from "./photo";

it("holds the gameplay camera while the player frames and resets a photo", () => {
  const photo = new PhotoMode();
  const normal = { bearing: Math.PI / 4, pitch: -0.05, distance: 2.4 };
  Object.assign(photo.live, normal);
  expect(photo.active).toBe(false);
  photo.open(66);
  expect(photo.current).toEqual(normal);
  const first = photo.revision;
  photo.look(0.15, 0.2);
  photo.zoom(1);
  photo.setLens(96);
  expect(photo.fov).toBe(90);
  photo.setLens(10);
  expect(photo.fov).toBe(30);
  expect(photo.revision).toBeGreaterThan(first);
  expect(photo.current.bearing).not.toBe(normal.bearing);
  expect(photo.current.distance).toBeLessThan(normal.distance);
  expect(photo.current.pitch).toBeGreaterThan(normal.pitch);
  expect(photo.live).toEqual(normal);
  photo.reset();
  expect(photo.fov).toBe(66);
  expect(photo.current).toEqual(normal);
  photo.zoom(-100);
  photo.look(1, 99);
  expect(photo.current.distance).toBeLessThanOrEqual(23);
  expect(photo.current.pitch).toBeLessThanOrEqual(1.05);
  photo.toggleKnight();
  expect(photo.knight).toBe(false);
  photo.close();
  expect(photo.current).toEqual(normal);
  expect(photo.knight).toBe(true);
  expect(photo.active).toBe(false);
});

it("reads the canvas only on a requested frame and resolves a cancelled or failed export", async () => {
  const picture = new Blob(["test"], { type: "image/png" });
  const canvas = { toBlob: vi.fn((resolve: BlobCallback) => resolve(picture)) };
  const photo = new PhotoMode();
  await expect(photo.capture()).resolves.toBeNull();
  photo.open();
  photo.rendered(canvas);
  expect(canvas.toBlob).not.toHaveBeenCalled();
  const first = photo.revision;
  const request = photo.capture();
  expect(photo.revision).toBeGreaterThan(first);
  await expect(photo.capture()).resolves.toBeNull();
  photo.rendered(canvas);
  photo.rendered(canvas);
  expect(canvas.toBlob).toHaveBeenCalledOnce();
  await expect(request).resolves.toBe(picture);
  const failed = photo.capture();
  photo.rendered({
    toBlob() {
      throw new Error("Encoding unavailable");
    }
  });
  await expect(failed).resolves.toBeNull();
  const cancelled = photo.capture();
  photo.close();
  await expect(cancelled).resolves.toBeNull();
});
