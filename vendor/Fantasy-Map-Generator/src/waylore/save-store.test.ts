import { expect, it } from "vitest";
import { storyHash } from "./save-store";

it("keeps old saves and separates stories that share the same physical terrain", async () => {
  expect(await storyHash("map")).toBe("map");
  const storm = await storyHash("map", "Storm");
  expect(await storyHash("map", " Storm ")).toBe(storm);
  expect(await storyHash("map", "Drought")).not.toBe(storm);
  expect(await storyHash("isle", "Storm")).not.toBe(storm);
});
