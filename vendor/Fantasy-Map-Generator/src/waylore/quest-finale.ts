import type { Region } from "./blueprint";
import type { Place } from "./frontier";
import { type Bargain, type Lore, validBargain } from "./legends";
import type { Beat, Ending, Quest, Setting } from "./quest-stories";
import type { QuestSite } from "./trail-book";

const traditions: Record<Region, { dangers: string[]; prices: string[] }> = {
  winter: {
    dangers: ["avalanches on the pass", "wolves on the winter road", "thin ice on the lake"],
    prices: ["the glow of the northern lights", "the sound of sleigh bells", "the art of carving ice"]
  },
  dunes: {
    dangers: ["dry wells", "sandstorms on the caravan road", "mirages that lead travellers astray"],
    prices: ["the shade of the date palms", "the blue of the evening sky", "the taste of sweet mint tea"]
  },
  lagoon: {
    dangers: ["shipwrecks on the outer reef", "storms at the harbour mouth", "the pull of the undertow"],
    prices: ["the songs of the pearl divers", "the scent of flowering lime", "the turtles on the nesting beach"]
  },
  basalt: {
    dangers: ["lava breaking through the ridge", "ash in the wells", "the collapse of the old mine"],
    prices: ["the warmth of the hot springs", "the craft of blowing glass", "the last orchard on the mountain"]
  },
  haunted: {
    dangers: ["the voices in the mist", "nightmares that spread from house to house", "the dead at the gates"],
    prices: ["the memory of familiar faces", "the names on the old graves", "the last living elm"]
  },
  crystal: {
    dangers: ["falling shards", "the blinding light of the spires", "echoes that shatter stone"],
    prices: ["the violet glow of the river", "the sound of crystal chimes", "the colours in the stained glass"]
  },
  pasture: {
    dangers: ["frost at flowering time", "blight in the barley", "foxes in the henhouse"],
    prices: ["the scent of fresh bread", "the midsummer fair", "the cider from the oldest orchard"]
  },
  woodland: {
    dangers: ["forest fires", "root rot in the old grove", "falling trees on the north road"],
    prices: ["the dawn chorus", "the autumn colours", "the taste of wild honey"]
  },
  marsh: {
    dangers: ["fever in the lowlands", "floods in the reed beds", "false lights on the water"],
    prices: ["the dance of the fireflies", "the scent of water lilies", "the cranes that return each spring"]
  }
};

function terms(world: Setting, local?: Bargain): Bargain {
  if (local && validBargain(local)) return local;
  const { region, seed } = world;
  const { dangers } = traditions[region];
  const { prices } = traditions[world.local];
  return { danger: dangers[(seed >>> 11) % dangers.length], price: prices[(seed >>> 19) % prices.length] };
}

// The player visits one of two people they already met. The final vote is always at their own camp.
export function finale(
  world: Setting,
  lore: Lore,
  points: Place[],
  camp: QuestSite,
  story: Ending,
  mystery: Ending,
  credited: boolean
): Quest {
  const { town, witness, mark, seed } = world;
  const { guild, relic, patron } = lore;
  const { danger, price } = terms(world, lore.bargain);
  const title = `The Price of the ${relic}`;
  const gift = (label: string) =>
    label.startsWith(`${patron}’s `) ? label : `the ${label[0].toLowerCase()}${label.slice(1)}`;
  const place = camp.watch ? "the watch post" : "the refuge";
  const pledge = `The ${relic} can protect ${town} from ${danger}. In exchange, the town must give up ${price} forever.`;
  const keeper = credited ? patron : `the keeper of the ${mark} camp`;
  const council = (speaker: string): Beat => ({
    site: camp,
    goal: "Decide the relic’s fate",
    scene: `${speaker} reads the pact aloud beside the fire. ${pledge}`,
    options: [
      {
        label: "Pay the price · Raise a ward",
        result: {
          text: `A blue flame rises at ${place}. It will keep ${town} safe from ${danger}. Each year ${speaker} comes back to tell the children about ${price}.`,
          keepsake: `${mark} ward of ${town}`,
          fate: "ward"
        }
      },
      {
        label: "Refuse · Hang a warning bell",
        result: {
          text: `The flame stays gold. ${town} keeps ${price}. To guard against ${danger}, ${speaker} hangs a brass bell at ${place}. The first night, every family sends a volunteer.`,
          keepsake: `Bell of ${town}`,
          fate: "bell"
        }
      }
    ]
  });
  const hear = (index: number, name: string, scene: string): Beat => ({
    site: { ...points[index], kind: "quest", id: `quest/${index}`, name, prop: "witness" },
    goal: `Hear ${name}’s case`,
    scene,
    options: [{ label: `Bring ${name} to camp`, result: council(name) }]
  });
  return {
    title,
    hook: `The ${guild} found the same seal on ${gift(story.keepsake)} and ${gift(mystery.keepsake)}. A matching coffer lies where you solved the mystery.`,
    start: {
      site: { ...points[5], kind: "quest", id: "quest/5", name: "Sealed coffer", prop: "chest" },
      goal: "Fit the keepsakes to the seal",
      scene: `The lid opens on a pact addressed to ${keeper}. ${pledge} Whose counsel will you take to the fire?`,
      options: [
        {
          label: `Ask ${patron} about the danger`,
          result: hear(
            seed & 2 ? 1 : 0,
            patron,
            camp.watch
              ? `“I’ve watched for ${danger} from our post. A flag only helps those who can see it. Let the ward reach the rest.”`
              : `“We made beds for strangers. How many will reach us through ${danger}? I’d light the ward tonight.”`
          )
        },
        {
          label: `Ask ${witness} about the cost`,
          result: hear(
            4,
            witness,
            `“I asked the eldest in ${town} what they’d miss most. They all said the same thing. We can’t give up ${price}. Give me a bell and I’ll take the first watch.”`
          )
        }
      ]
    }
  };
}
