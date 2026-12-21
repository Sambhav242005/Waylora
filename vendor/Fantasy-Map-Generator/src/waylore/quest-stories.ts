import { type Region, regionAt } from "./blueprint";
import type { Frontier, Place } from "./frontier";
import { scatter } from "./frontier";
import { guildLegend, type Legend, type Lore, namedCharacter, regionalLegend } from "./legends";
import { tradeLegend } from "./trade-legends";
import type { QuestSite } from "./trail-book";

export interface Ending {
  text: string;
  keepsake: string;
  appeal?: string;
  fate?: QuestSite["fate"];
}

interface Option {
  label: string;
  // A string is a clue to try again. It can never grant progress.
  result: Beat | Ending | string;
}

export interface Beat {
  site: QuestSite;
  goal: string;
  scene: string;
  options: Option[];
}

export interface Quest {
  title: string;
  hook: string;
  start: Beat;
}

const folklore: Record<Region, [string, string, string]> = {
  winter: ["Rime Wardens", "Foxfire Brooch", "Snow keeps every footprint until the first warm morning."],
  dunes: ["Glass Blowers", "Brass Sun", "A cup of water outweighs a crown at noon."],
  lagoon: ["Tide Pilots", "White Conch", "A reef is a road for those who know the tide."],
  basalt: ["Ember Smiths", "Cinder Ring", "When the forge falls quiet, listen to the mountain."],
  haunted: ["Night Porters", "Hollow Key", "Leave a place at the table for the one who remembers your name."],
  crystal: ["Prism Cutters", "Violet Lens", "A promise spoken here takes a hundred years to fade."],
  pasture: ["Barley Threshers", "Golden Sickle", "Bread tastes best when the miller stays for supper."],
  woodland: ["Green Foresters", "Oakheart Seal", "A tree remembers the hand that planted it."],
  marsh: ["Reed Weavers", "Heron Feather", "In the marsh, even a house needs a good knot."]
};

// Preserve an unambiguous request even if the model supplied a different motif.
// Mixed or negated descriptions keep the model's interpretation.
export function storyRequests(description: string) {
  const positive = description.replace(/\b(?:no|not|never|without|avoid|except|don['’]t)\b[^.!?;\n]*/gi, "");
  const text = positive.toLowerCase();
  const single = <T extends string>(cues: Record<T, RegExp>) => {
    const matches = (Object.keys(cues) as T[]).filter(key => cues[key].test(text));
    return matches.length === 1 ? matches[0] : undefined;
  };
  const region = single<Region>({
    winter: /\b(frozen|snow\w*|glaciers?|winter|icy|ice|arctic)\b/,
    dunes: /\b(deserts?|dunes?|sahara)\b/,
    lagoon: /\b(tropical|palms?|lagoons?)\b/,
    basalt: /\b(volcan\w*|lava|magma|basalt)\b/,
    haunted: /\b(haunted|cursed|undead|dead trees)\b/,
    crystal: /\bcrystal\w*\b/,
    pasture: /\b(farmland|pastures?|countryside|meadows?)\b/,
    woodland: /\b(woodlands?|forests?|woods)\b/,
    marsh: /\b(marsh|marshes|marshy|swamps?|wetlands?|bogs?)\b/
  });
  const mystery = single<Lore["mystery"]>({
    counterfeit: /\b(forger(?:y|ies)|counterfeits?|fake relics?|forged (?:seal|coins?|artifacts?))\b/,
    rescue:
      /\b(rescue|missing (?:people|person|apprentice|travell?er|scout|pilot)|lost (?:apprentice|travell?er|scout|pilot))\b/,
    signal: /\b(coded (?:messages?|signals?)|secret codes?|ciphers?|decode)\b/
  });
  return { region, mystery, character: namedCharacter(positive) };
}

export function setting(field: Frontier, landing: Place, seed: number, requested?: Region) {
  const { terrain } = field;
  const { blueprint } = terrain;
  const region: Region =
    requested ??
    blueprint?.primary ??
    (
      [
        "lagoon",
        "dunes",
        "dunes",
        "pasture",
        "pasture",
        "woodland",
        "woodland",
        "woodland",
        "woodland",
        "winter",
        "winter",
        "winter",
        "marsh"
      ] as const
    )[field.at(landing.x, landing.z).biome] ??
    "woodland";
  const local = requested ?? (blueprint ? regionAt(blueprint, landing.x, landing.z) : region);
  const pick = <T>(list: readonly T[], salt: number) => list[Math.floor(scatter(salt, 71, seed) * list.length)];
  const town =
    pick(terrain.settlements, 1)?.name || pick(["Bracken", "Foxholt", "Ester", "Dunwick", "Longreach", "Wrenford"], 2);
  const patron = pick(
    [
      "Nessa",
      "Ivo",
      "Kiran",
      "Tala",
      "Olwen",
      "Rafi",
      "Asha",
      "Ansel",
      "Perrin",
      "Yuna",
      "Kestrel",
      "Tomas",
      "Suri",
      "Ren",
      "Vera",
      "Miro",
      "Jori",
      "Tamsin",
      "Mei",
      "Alden"
    ],
    3
  );
  const [guild, relic, proverb] = folklore[local];
  const lore: Lore = { patron, guild, relic, proverb, mystery: pick(["rescue", "counterfeit", "signal"] as const, 4) };
  const mark = pick(["Fox", "Hare", "Owl", "Wren", "Stag", "Swan", "Lark", "Hound"], 5);
  const witness = pick(["Kit", "Reed", "Joss", "Arlo", "Lark", "Pip", "Moss", "Val", "Lin", "Bo"], 6);
  return { town, region, local, lore, mark, witness, seed, blueprint };
}

export type Setting = ReturnType<typeof setting>;

export function legendFor(world: Setting, lore: Lore): Legend {
  const { town, region, blueprint } = world;
  const patron = lore.patron;
  const personal = tradeLegend(region, lore, town);
  if (personal) return personal;
  if (
    blueprint &&
    blueprint.axis !== "uniform" &&
    [blueprint.primary, blueprint.secondary].includes("winter") &&
    [blueprint.primary, blueprint.secondary].includes("basalt")
  ) {
    return {
      title: `The Two Winters of ${town}`,
      patron,
      hook: `Every spring the fire country sends a furnace to ${town}. This time the snow has caught fire.`,
      testimony: "I build the furnaces. My sister tends the glacier. We haven’t spoken since the river changed course.",
      discovery:
        "Two pieces of a broken valve fit together. Hot water has been piped under the ice to keep the mountain pass open. The glacier is hollow.",
      first: {
        action: "Shut the pass",
        ending: `The glacier freezes solid. ${patron} and the ice tenders spend the long winter building a new road together.`,
        keepsake: "Frosted valve",
        appeal: "The builders of the new road need a watch above the pass to warn them when the ice shifts."
      },
      second: {
        action: "Drain the glacier",
        ending: `The meltwater runs down the old riverbed. The pass stays open, and ${patron}’s sister becomes the first ferryman.`,
        keepsake: "Basalt oar pin",
        appeal:
          "The new ferry draws travellers from both sides of the divide. Its passengers need a shelter for the night."
      }
    };
  }
  return world.seed & 4 ? guildLegend(region, lore, town) : regionalLegend(region, patron, town);
}

function stop(points: Place[], id: number, name: string, prop: QuestSite["prop"]): QuestSite {
  return { ...points[id], kind: "quest", id: `quest/${id}`, name, prop };
}
const option = (label: string, result: Option["result"]): Option => ({ label, result });

export function mainQuest(world: Setting, story: Legend, points: Place[]): Quest {
  const { title, hook, patron, discovery, testimony } = story;
  const decision = (r: Legend["first"], id: number) => {
    const site =
      id === 2 ? stop(points, id, `${world.mark} beacon`, "beacon") : stop(points, id, `${world.mark} stone`, "stone");
    return option(r.action, {
      site,
      goal: `Reach the ${site.name}`,
      scene:
        id === 2
          ? `“${r.action}.” One flame will carry your decision to ${world.town}.`
          : `“${r.action}.” A courier waits by the stone to carry your instructions to ${world.town}.`,
      options: [
        option(id === 2 ? "Light the beacon" : "Send the sealed orders", {
          text: r.ending,
          keepsake: r.keepsake,
          appeal: r.appeal
        })
      ]
    });
  };
  if (world.seed & 2) {
    const witness: Beat = {
      site: stop(points, 1, patron, "witness"),
      goal: `Hear ${patron}’s account`,
      scene: `“${testimony}”`,
      options: [decision(story.first, 2), decision(story.second, 3)]
    };
    return {
      title,
      hook,
      start: {
        site: stop(points, 0, `${patron}’s chest`, "chest"),
        goal: `Inspect ${patron}’s chest`,
        scene: discovery,
        options: [option(`Find ${patron}`, witness)]
      }
    };
  }
  const evidence: Beat = {
    site: stop(points, 1, `${patron}’s cache`, "chest"),
    goal: "Search the hidden cache",
    scene: discovery,
    options: [decision(story.first, 2), decision(story.second, 3)]
  };
  return {
    title,
    hook,
    start: {
      site: stop(points, 0, patron, "witness"),
      goal: `Speak with ${patron}`,
      scene: `“${testimony}”`,
      options: [option("Follow the lead", evidence)]
    }
  };
}

// Shuffle clues and answers separately. Remember only successful answers.
function rotate<T>(a: T[], n: number) {
  return [...a.slice(n % a.length), ...a.slice(0, n % a.length)];
}

export function mysteryQuest(world: Setting, lore: Lore, points: Place[]): Quest {
  const { guild, relic, mystery } = lore;
  const { mark, town, witness, seed } = world;
  const giver = stop(points, 4, witness, "witness");
  const [metal, other] = rotate(["brass", "iron", "silver"], seed);
  const [shape, second, third] = rotate(["crescent", "star", "leaf"], seed >>> 3);
  const hint = (options: Option[]) => rotate(options, seed >>> 9);
  // A signal means something different to a glass cutter, a border guard and a smith.
  function investigation(spec: {
    title: string;
    hook: string;
    clue: string;
    action: string;
    site: string;
    question: string;
    solution: string;
    mistakes: [string, string][];
    finish: string;
    reveal: string;
    ending: string;
    keepsake: string;
  }): Quest {
    const rescue = mystery === "rescue";
    const meet: Beat = {
      site: stop(points, 6, rescue ? "Stranded traveller" : guild, "witness"),
      goal: spec.finish,
      scene: spec.reveal,
      options: [option(rescue ? "Guide them home" : "Give the report", { text: spec.ending, keepsake: spec.keepsake })]
    };
    const challenge: Beat = {
      site: stop(points, 5, spec.site, rescue ? "stone" : mystery === "counterfeit" ? "chest" : "beacon"),
      goal: spec.action,
      scene: spec.question,
      options: hint([option(spec.solution, meet), ...spec.mistakes.map(([label, clue]) => option(label, clue))])
    };
    return {
      title: spec.title,
      hook: spec.hook,
      start: {
        site: giver,
        goal: `Speak to ${witness}`,
        scene: `“${spec.clue}”`,
        options: [option("Take the clue", challenge)]
      }
    };
  }

  if (
    mystery === "signal" &&
    world.blueprint &&
    world.blueprint.axis !== "uniform" &&
    world.blueprint.primary !== world.blueprint.secondary
  ) {
    return investigation({
      title: `Two Flags over ${town}`,
      hook: `The ${guild} have called a truce. Neither side will cross the border until both see a flag they trust.`,
      clue: `Our side accepts the ${shape} or the ${second}. The other side won’t fly a ${second}.`,
      action: "Choose the truce flag",
      site: "Border mast",
      question: `The other watch sends its list. They accept the ${third} or the ${shape}. Which flag will both sides honour?`,
      solution: `Raise the ${shape}`,
      mistakes: [
        [`Raise the ${second}`, "The other watch refuses that flag."],
        [`Raise the ${third}`, "Which two signs will your side accept?"]
      ],
      finish: "Meet the border delegates",
      reveal: `Two delegates step forward carrying matching halves of the ${relic}. It was broken when their grandparents drew the border.`,
      ending: `The two halves fit. The delegates choose a new place for the border market, right under the flag you raised.`,
      keepsake: `Embroidered ${shape}`
    });
  }

  if (mystery === "signal" && world.region === "dunes") {
    const [ahead, right, back, left] = rotate(["north", "east", "south", "west"], seed >>> 7);
    const clockwise = Boolean(seed & 1);
    return investigation({
      title: `The Mirror of ${town}`,
      hook: `A dust storm has erased the caravan road. The ${guild} have one mirror bright enough to signal the outriders.`,
      clue: `The caravan vanished to the ${clockwise ? "right" : "left"} of the old survey arrow. Stand as if you were facing along the arrow.`,
      action: "Aim the sun mirror",
      site: "Mirror stand",
      question: `The carved arrow points ${ahead}. Which way should you send the flash?`,
      solution: `Face ${clockwise ? right : left}`,
      mistakes: [
        [`Face ${back}`, "That’s a half turn. Try a quarter turn."],
        [`Face ${clockwise ? left : right}`, "Turn the other way from the arrow."]
      ],
      finish: "Meet the caravan scout",
      reveal: `The scout holds up the ${relic}. “That speck of light was enough. All twelve wagons saw it.”`,
      ending: `${witness} sets a line of small mirrors on the road to ${town}. The next storm finds the drivers flashing jokes from wagon to wagon.`,
      keepsake: "Pocket sun mirror"
    });
  }

  if (mystery === "signal" && world.region === "basalt") {
    const taps = 2 + (seed % 4);
    return investigation({
      title: `The Hammer Below ${town}`,
      hook: `An abandoned forge answers the ${guild} every night. Someone below the ash still knows the old work song.`,
      clue: `Each shift rings ${taps} blows. To call two shifts, double the count. Let the mountain make the last blow for you.`,
      action: "Strike the shift bell",
      site: "Iron alarm",
      question: "The last strike always echoes once. How many blows must you make yourself to call two shifts?",
      solution: `${2 * taps - 1} blows`,
      mistakes: [
        [`${2 * taps} blows`, "The mountain contributes one of those strikes."],
        [`${2 * taps + 1} blows`, "The echo adds a strike. Subtract it from the total."]
      ],
      finish: "Find the night smith",
      reveal: `A soot-streaked smith climbs into the light. “At last. I’ve been ringing for someone to take my place since the eruption.”`,
      ending: `The ${guild} take turns at the forge. The old smith falls asleep at breakfast with the ${relic} still in hand.`,
      keepsake: "Tiny iron bell"
    });
  }

  if (mystery === "signal" && world.region === "crystal") {
    const [low, mid, high] = rotate(["violet", "amber", "jade"], seed >>> 5);
    return investigation({
      title: `The Missing Note of ${town}`,
      hook: `The ${guild} tune three crystal pipes every evening. A new echo has begun cracking the windows.`,
      clue: `The ${low} pipe sounds lower than the ${mid} pipe. Only the middle note will cancel the echo.`,
      action: "Tune the pipes",
      site: "Crystal chimes",
      question: `The maker has marked the ${high} pipe as the highest note. Which pipe sits between the other two?`,
      solution: `Play ${mid}`,
      mistakes: [
        [`Play ${high}`, "That’s the highest note. You need a lower one."],
        [`Play ${low}`, "Two notes are higher than that one."]
      ],
      finish: "Listen with the glass cutter",
      reveal: `The ${relic} vibrates in its case. A glass cutter opens the lid and the last echo melts away.`,
      ending: `${witness} lines the case with felt. At sunset the town opens its windows to hear the pipes again.`,
      keepsake: `${mid[0].toUpperCase() + mid.slice(1)} tuning bead`
    });
  }

  if (mystery === "rescue" && (world.region === "lagoon" || world.region === "marsh")) {
    const [first, later] = rotate(["white", "red", "blue"], seed >>> 6);
    return investigation({
      title: `A Boat Adrift from ${town}`,
      hook: `Three boats have drifted out of sight. Two are empty. The ${guild} can send one pilot before the tide changes.`,
      clue: `The missing pilot took a boat with a ${first} sail. It had a ${shape} painted on the bow.`,
      action: "Pick the rescue pennant",
      site: "Pilot’s post",
      question: "The lookout points to three pennants. Which boat should the pilot follow?",
      solution: `${first} · ${shape}`,
      mistakes: [
        [`${later} · ${shape}`, "That bow is right. Check the sail."],
        [`${first} · ${second}`, "Same sail, different bow."]
      ],
      finish: "Bring the pilot ashore",
      reveal: `The lost pilot sits on an overturned boat, holding the ${relic} above the water. “Take this first. I promised to bring it back dry.”`,
      ending: `The ${guild} hang the wet sail on the harbour wall. Everyone in ${town} learns the rescue signs by heart.`,
      keepsake: "Painted boat peg"
    });
  }

  if (mystery === "rescue" && world.region === "haunted") {
    const [word, falseWord] = rotate(["ash", "oak", "thorn", "yew"], seed >>> 5);
    return investigation({
      title: `The Echo of ${witness}`,
      hook: `A scout from ${town} disappeared in the mist. Three voices claim to be the scout. Two will lead you astray.`,
      clue: `The dead here can only repeat your words. My friend knows to answer “${word}” when I call “${falseWord}”.`,
      action: "Listen for the living voice",
      site: "Whisper stone",
      question: `You call “${falseWord}”. Two voices answer “${falseWord}”. The third answers “${word}”. Which voice is alive?`,
      solution: `Follow “${word}”`,
      mistakes: [
        [`Follow “${falseWord}”`, "Those voices only repeat what they heard."],
        ["Follow the loudest", "Loudness tells you nothing here. Listen for the reply."]
      ],
      finish: "Lead the scout out",
      reveal: `The scout is holding the ${relic} over both ears. “They sound so much like people I miss.”`,
      ending: `The ${guild} now travel in pairs. Each pair carries a private word the mist has never heard.`,
      keepsake: `Sprig of ${word}`
    });
  }

  if (mystery === "counterfeit" && lore.trade === "routes") {
    const [near, middle, far] = rotate(["arch", "mill", "tower"], seed >>> 6);
    return investigation({
      title: `A False Road to the ${relic}`,
      hook: `The ${guild} have accused a mapmaker of selling false directions to the ${relic}. ${lore.patron} asks you to compare three charts.`,
      clue: `The ${middle} stands between the ${far} and the ${near}. I rested there halfway through the journey.`,
      action: "Identify the true chart",
      site: "Survey case",
      question: `An old toll receipt puts the ${near} closest to ${town}. Starting at the town gate, which order is right?`,
      solution: `${near} · ${middle} · ${far}`,
      mistakes: [
        [`${near} · ${far} · ${middle}`, `${witness} rested at the ${middle} halfway along the road.`],
        [`${far} · ${middle} · ${near}`, "That’s the way back. Read from the town gate."]
      ],
      finish: "Bring the chart to the mapmaker",
      reveal:
        "The mapmaker holds the three charts to a lamp. Someone cut two apart and glued them back together. The guild treasurer’s seal runs along both seams.",
      ending: `The ${guild} repay the travellers. ${lore.patron} marks the true route in blue, and the mapmaker hangs the two forgeries above the treasurer’s old desk.`,
      keepsake: `Surveyor’s seal of ${town}`
    });
  }

  if (mystery === "rescue" && lore.trade === "music") {
    const [first, reply, last] = rotate(["low", "middle", "high"], seed >>> 7);
    return investigation({
      title: `The Unplayed Note of ${town}`,
      hook: `An apprentice carrying the ${relic} has vanished. The ${guild} have heard bells answering from three different trails.`,
      clue: "We use three notes. Low, middle and high. I taught the apprentice to answer with the one note I leave out.",
      action: "Listen for the missing note",
      site: "Tuning stone",
      question: `${lore.patron} rings the ${first} note and then the ${last} note. Three bells reply. Which sound leads to the apprentice?`,
      solution: `Follow the ${reply} note`,
      mistakes: [
        [`Follow the ${first} note`, "That repeats the first note. Listen for a new one."],
        [`Follow the ${last} note`, "That’s an echo of the second note. Which note is missing?"]
      ],
      finish: "Reach the stranded apprentice",
      reveal: `The apprentice has tied a bell to a bent branch. “I couldn’t climb the bank with the ${relic} in my arms. Every gust bought me another chance.”`,
      ending: `${witness} brings the apprentice home to ${town}. At the next concert, ${lore.patron} leaves a gap in the music and the whole crowd sings the missing note.`,
      keepsake: `${lore.patron}’s three-tone chime`
    });
  }

  if (mystery === "counterfeit") {
    const returnItem: Beat = {
      site: stop(points, 6, `${guild}`, "witness"),
      goal: "Deliver the original",
      scene: `An elder reaches for the ${relic}. Behind her, a young smith hides two sets of matching dies. The copies were practice pieces made for an apprenticeship.`,
      options: [
        option("Vouch for the apprentice", {
          text: `The elder puts the apprentice to work stamping every copy with a tiny ${mark.toLowerCase()}. Nobody in ${town} is fooled twice.`,
          keepsake: `${mark} stamp`
        }),
        option("Hand over the dies", {
          text: `The elder locks the dies away. The young smith starts making something entirely new and sends you the first one.`,
          keepsake: "Folding spoon"
        })
      ]
    };
    const test: Beat = {
      site: stop(points, 5, "Workshop chest", "chest"),
      goal: `Identify the ${relic}`,
      scene: "Three identical pieces lie under a cloth. Only their maker’s marks differ. Which will you carry back?",
      options: hint([
        option(`${metal} · ${shape}`, returnItem),
        option(`${other} · ${shape}`, "The design matches. Check the metal against the smith’s receipt."),
        option(`${metal} · ${second}`, "The metal is right, but the stamp belongs to another workshop.")
      ])
    };
    return {
      title: `Three Versions of the ${relic}`,
      hook: `The ${guild} paid for a single masterpiece. The workshop delivered three. Only the original can settle a debt in ${town}.`,
      start: {
        site: giver,
        goal: `Question ${witness}`,
        scene: `“The receipt says ${metal}. And I remember the smith pressing a ${shape} into the back. Both marks have to match.”`,
        options: [option("Take the receipt", test)]
      }
    };
  }
  if (mystery === "rescue") {
    const rescue: Beat = {
      site: stop(points, 6, "Lost apprentice", "witness"),
      goal: "Reach the apprentice",
      scene: `“I stopped to help a stranger who’d lost a wheel. I’ll miss the ceremony. Will you take the ${relic} on ahead?”`,
      options: [
        option("Carry it on ahead", {
          text: `The ceremony starts on time. ${witness} saves a place at the high table for the late apprentice.`,
          keepsake: "Ceremonial sash pin"
        }),
        option("Stay and mend the wheel", {
          text: `You arrive together after dark. The ${guild} move the ceremony outside and light the road for the next travellers.`,
          keepsake: "Carved wheel spoke"
        })
      ]
    };
    const trail: Beat = {
      site: stop(points, 5, "Forked trail", "stone"),
      goal: "Read the tracks",
      scene: "Three trails lead away from the stone. Which prints belong to the apprentice?",
      options: hint([
        option(`Left heel · ${shape}`, rescue),
        option(`Right heel · ${shape}`, "The right heel is unbroken. Check the other foot."),
        option(`Left heel · ${third}`, "That print carries a different pattern. Look for the repaired heel.")
      ])
    };
    return {
      title: `The Lost Trail of ${town}`,
      hook: `An apprentice carrying the ${relic} never reached ${town}. The ${guild} have called off the search. One friend is still looking.`,
      start: {
        site: giver,
        goal: `Meet ${witness}`,
        scene: `“I mended those boots myself. A ${shape} of nails on the left heel. You’ll know that print anywhere.”`,
        options: [option("Follow the trail", trail)]
      }
    };
  }
  const marks = [shape, second, third];
  if (seed & 1) marks.reverse();
  const signal = stop(points, 5, `${mark} lantern`, "beacon");
  const riddle: Beat = {
    site: signal,
    goal: "Answer the lantern",
    scene: `Three shutters bear the same marks. The keeper’s note says “Answer in reverse.” Which signal do you send?`,
    options: hint([
      option([...marks].reverse().join(" · "), {
        site: stop(points, 6, "Reply box", "chest"),
        goal: "Collect the reply",
        scene: `A light winks back. The box holds the ${relic} and a letter in ${witness}’s hand. “Some messages only get through when you start at the end.”`,
        options: [
          option("Return the lost letter", {
            text: `The ${guild} read the message backwards. It’s an apology. Two keepers who spent ten years signalling in silence finally speak.`,
            keepsake: `${mark} lantern key`
          })
        ]
      }),
      option(marks.join(" · "), "That repeats the call. Start with the last mark you saw."),
      option(rotate(marks, 2).join(" · "), "The first shutter is right. The middle mark stays in the middle.")
    ])
  };
  return {
    title: `The Silent ${mark} of ${town}`,
    hook: `The ${guild} have lost contact with their last watch. A lantern near ${town} repeats a call no one remembers how to answer.`,
    start: {
      site: giver,
      goal: `Ask ${witness} about the call`,
      scene: `“I wrote down every flash. In order, they read ${marks.join(" · ")}. The keeper left a note on the lantern.”`,
      options: [option("Record the signal", riddle)]
    }
  };
}

export function aftermath(world: Setting, lore: Lore, points: Place[], ending: Ending, first: boolean): Quest {
  const { town, mark } = world;
  const { patron, guild } = lore;
  const title = first ? `The ${mark} Watch at ${town}` : `A Refuge for ${town}`;
  const site = stop(points, first ? 2 : 3, title, first ? "beacon" : "stone");
  const camp: Beat = {
    site,
    goal: first ? "Raise the watch flag" : "Make a traveller’s shelter",
    scene: first
      ? `The ${guild} bring a flag stitched with ${mark === "Owl" ? "an" : "a"} ${mark.toLowerCase()}. They ask whose story belongs on the pole.`
      : `A dry bunk, a kettle and a blank guestbook. The first traveller asks how the refuge came to be.`,
    options: [
      option(`Credit ${patron}`, {
        text: `Word reaches ${town}. People come to trade stories of ${patron}, and someone always keeps a lamp burning for you.`,
        keepsake: `${patron}’s ${mark} lantern`
      }),
      option("Leave the name unwritten", {
        text: `Each traveller adds a line to the story. In ${town}, the youngest children have already invented a dozen endings.`,
        keepsake: `${mark} quill of ${town}`
      })
    ]
  };
  return {
    title,
    hook: `${ending.appeal} The ${guild} have sent supplies.`,
    start: {
      site: stop(points, first ? 7 : 8, first ? "Flag maker’s bundle" : "Shelter supplies", "chest"),
      goal: first ? "Unpack the watch flag" : "Gather shelter supplies",
      scene: `The wrapping shows the ${ending.keepsake.toLowerCase()} in careful detail. Inside ${first ? "is a length of heavy cloth for the beacon" : "are tent ropes and a folded canvas for the old stone"}.`,
      options: [option(first ? "Carry the flag" : "Pack the canvas", camp)]
    }
  };
}
