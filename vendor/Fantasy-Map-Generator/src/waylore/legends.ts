import type { Region } from "./blueprint";

interface Resolution {
  action: string;
  ending: string;
  keepsake: string;
  appeal: string;
}

export interface Legend {
  title: string;
  patron: string;
  hook: string;
  testimony: string;
  discovery: string;
  first: Resolution;
  second: Resolution;
}

export interface Bargain {
  danger: string;
  price: string;
}

export function validBargain(terms: Bargain) {
  const phrase = (s: string, min: number, max: number) =>
    typeof s === "string" && s.length >= min && s.length <= max && /^\p{L}[\p{L} ’'-]*\p{L}$/u.test(s);
  return (
    phrase(terms?.danger, 3, 60) &&
    phrase(terms.price, 5, 68) &&
    /^(?:a|an|the) /.test(terms.price) &&
    terms.danger.toLowerCase() !== terms.price.toLowerCase()
  );
}

export interface Lore {
  trade?: Trade;
  bargain?: Bargain;
  patron: string;
  guild: string;
  relic: string;
  proverb: string;
  mystery: "counterfeit" | "signal" | "rescue";
}

function name(value: unknown, min: number, max: number) {
  return (
    typeof value === "string" &&
    value.trim().length >= min &&
    value.length <= max &&
    !["the", "an", "none", "null"].includes(value.toLowerCase()) &&
    /^\p{L}[\p{L} ’'&-]*\p{L}$/u.test(value)
  );
}

// A person named by the player takes precedence over a suggested name.
// Require a human role so place names and named objects never become the patron.
const roles = {
  routes: ["cartographer", "mapmaker", "surveyor", "navigator", "guide", "pathfinder", "scout", "explorer"],
  music: ["bellmaker", "bellringer", "musician", "singer", "bard", "drummer", "fiddler", "piper", "minstrel"],
  gardens: ["healer", "gardener", "herbalist", "botanist", "farmer", "apothecary", "physician"],
  workshop: ["smith", "blacksmith", "clockmaker", "inventor", "mechanic", "builder", "weaver", "potter", "artisan"],
  watch: ["guardian", "guard", "knight", "warden", "ranger", "soldier", "sentinel", "watchman", "gatekeeper"],
  water: ["boatwright", "boatmaker", "fisher", "fisherman", "ferrywoman", "ferryman", "sailor", "shipwright", "pilot"],
  local: [
    "hero",
    "heroine",
    "person",
    "child",
    "man",
    "woman",
    "friend",
    "wizard",
    "witch",
    "mage",
    "queen",
    "king",
    "prince",
    "princess",
    "apprentice",
    "traveller",
    "traveler",
    "merchant",
    "scholar",
    "girl",
    "boy",
    "elder",
    "captain"
  ]
};
type Trade = keyof typeof roles;

export function namedCharacter(description: string) {
  const cast = [];
  const pattern =
    /\b([a-zA-Z]+)\s+(?:[Nn]amed|[Cc]alled)\s+["“]?(\p{L}[\p{L}’'-]*(?:[ ]+\p{Lu}[\p{L}’'-]*){0,2})(?=$|[\s.,"”!?;:])/gu;
  for (const [, role, given] of description.matchAll(pattern)) {
    const patron = given[0].toUpperCase() + given.slice(1);
    const trade = (Object.keys(roles) as Trade[]).find(key => roles[key].includes(role.toLowerCase()));
    if (trade && name(patron, 2, 24)) cast.push({ patron, trade });
  }
  if (cast.length === 1) return cast[0];
}

export function validLore(t: Lore) {
  return (
    name(t?.patron, 2, 24) &&
    (t.trade === undefined || (typeof t.trade === "string" && Object.hasOwn(roles, t.trade))) &&
    name(t.guild, 4, 34) &&
    name(t.relic, 3, 32) &&
    typeof t.proverb === "string" &&
    t.proverb.trim().length >= 12 &&
    t.proverb.length <= 130 &&
    !/[<>\p{Cc}\p{Cf}]/u.test(t.proverb) &&
    ["counterfeit", "signal", "rescue"].includes(t.mystery)
  );
}

export function outcome(action: string, ending: string, keepsake: string, appeal: string): Resolution {
  return { action, ending, keepsake, appeal };
}

export function regionalLegend(region: Region, patron: string, town: string): Legend {
  switch (region) {
    case "winter":
      return {
        title: `The Last Stove of ${town}`,
        patron,
        hook: `Snow has sealed the pass. In ${town}, twelve families share the heat of a single iron stove.`,
        testimony: "I cast that stove from a cannon. Yesterday I heard a child knocking inside it.",
        discovery:
          "The maker’s plates show a speaking tube under the grate. The lost miners are alive. Cutting the stove open would let them out.",
        first: outcome(
          "Cut through the grate",
          `The miners claw their way into the kitchen. ${patron} spends the night breaking up furniture for twelve little fires.`,
          "Twisted stove key",
          "The rescued miners offer their last lamp for a watch that could spot the next collapse."
        ),
        second: outcome(
          "Send heat down the tube",
          `Warm air keeps the miners alive until the thaw. After a month underground they blink at the spring sun like owls.`,
          "Copper air valve",
          "The miners remember the warmth that reached them underground. They want to leave a warm bed for anyone caught in the snow."
        )
      };
    case "dunes":
      return {
        title: `The Wells of ${town}`,
        patron,
        hook: `Every public well in ${town} tastes of salt, but a caravan has fresh water to sell.`,
        testimony: "My father built the cisterns. His last drawing has a blue line that runs right off the page.",
        discovery:
          "A clay pipe hidden in the coffer fits the drawing. The caravan diverts water to an orchard where the dunes would otherwise swallow the road.",
        first: outcome(
          "Open the public sluice",
          `By noon the queues in ${town} are gone. The last orchard keeper leads the next caravan across the sand on foot.`,
          "Blue glazed spout",
          "With the orchard gone, the caravan has lost its landmark. The drivers need a flag they can see above the dunes."
        ),
        second: outcome(
          "Keep the orchard alive",
          `${patron} persuades the caravan to pay its toll in water. The road stays open, though every cup is measured.`,
          "Date seed bracelet",
          "Water rations run short on market days. The orchard keepers offer a shelter where travellers can wait for the cool of night."
        )
      };
    case "lagoon":
      return {
        title: `${patron} and the Seventh Sail`,
        patron,
        hook: `Six boats left ${town} for the fishing grounds. Seven sails came home, and nobody will claim the last boat.`,
        testimony: "When I lifted the hatch I heard my mother singing. We scattered her ashes here nine summers ago.",
        discovery:
          "A wax cylinder plays the song. Under it sits a chart of the hidden reef where the islanders shelter families fleeing the fleet.",
        first: outcome(
          "Give the pilots the chart",
          `The pilots thread the reef in darkness and bring thirty passengers ashore. By sunrise the fleet has seen the channel too.`,
          "Reef pilot’s dividers",
          "Now that the fleet knows the channel, the pilots need a lookout who can warn the families ashore."
        ),
        second: outcome(
          "Sink the chart",
          `The fleet sails past. Each night ${patron} plays the song over the water and a single boat slips through.`,
          "Shell music box",
          "The next boat guided in by the old song brings a family of six. They have nowhere dry to sleep."
        )
      };
    case "basalt":
      return {
        title: `The Red Hour of ${town}`,
        patron,
        hook: `The furnaces of ${town} all go cold at noon. The mountain starts ticking a minute later.`,
        testimony: "I built a clock for the foundry. Somebody has added a thirteenth tooth to every wheel.",
        discovery:
          "Inside the chest a brass model beats in time with the rock. The stolen hour drives a pump that cools the lava beneath the workers’ homes.",
        first: outcome(
          "Give the pump a second hour",
          `The ticking slows to a purr. The foundry closes early, and ${patron} teaches the apprentices to read by the warm pipes.`,
          "Thirteenth gear",
          "The new cooling shift needs a watch. A high flag could warn the workers if the pumps fall silent."
        ),
        second: outcome(
          "Vent the heat into the forge",
          `A river of white iron fills the moulds. The houses stand, but the smiths have to work in shifts all night to draw off the heat.`,
          "Obsidian punch",
          "The night smiths have been sleeping on the foundry steps. They send the first wages from the new shift to buy a shelter."
        )
      };
    case "haunted":
      return {
        title: `The Empty Chairs of ${town}`,
        patron,
        hook: `The inn at ${town} serves a second supper after midnight. Every chair is empty by the time the soup arrives.`,
        testimony: "I leave a heel of bread for my brother. This morning someone put it back in my pocket.",
        discovery:
          "The chest holds place cards for the dead. Each name spoken aloud lets a guest go home, but takes that name from the memory of the living.",
        first: outcome(
          "Read the names aloud",
          `Every door in ${town} swings open at once. ${patron} sets one fewer place for breakfast and cannot say why.`,
          "Nameless place card",
          "The innkeeper finds a blank card on the doorstep every morning. A flag might guide the last nameless guest home."
        ),
        second: outcome(
          "Bind the cards into a book",
          `The guests stay. Children come to the inn to learn their grandparents’ names, and the soup is always hot.`,
          "Silver book clasp",
          "More visitors arrive each evening to hear the names read. The inn has run out of beds for the living."
        )
      };
    case "crystal":
      return {
        title: `A Second Voice for ${patron}`,
        patron,
        hook: `Every promise made in ${town} rings in the crystal spires. Yesterday one of the spires took a promise back.`,
        testimony: "That was my voice. I swore to guard the bridge forever when I was seven.",
        discovery:
          "A tuning fork lies wrapped in a child’s glove. Struck against the spire it can release every oath in town, or keep them sounding for another century.",
        first: outcome(
          "Silence the spires",
          `${patron} crosses the bridge for the first time. At dawn the watch arrives anyway, each guard there by choice.`,
          "Silent fork",
          "The first volunteer watch wants a flag any neighbour can raise when the bridge is in danger."
        ),
        second: outcome(
          "Tune the old chorus",
          `The old promises hold. The townsfolk each take a turn at the bridge so ${patron} can sleep through the song.`,
          "Singing prism",
          "The new bridge guards need a place to sleep between turns. The spires have promised to wake them on time."
        )
      };
    case "pasture":
      return {
        title: `The Borrowed Spring of ${town}`,
        patron,
        hook: `One field near ${town} is ready for harvest before the rest have even been sown.`,
        testimony: "I planted my wedding ring there for luck. This morning I found it inside a loaf of bread.",
        discovery:
          "The grain chest holds ten rings and a sheaf of dated receipts. The miller has been borrowing harvests from the next ten years.",
        first: outcome(
          "Sow the grain again",
          `The field gives back its borrowed years. ${patron} cuts the last loaf into thin slices for a very long winter.`,
          "Ring of braided wheat",
          "The families planting the borrowed grain need a way to call for help at the first sign of frost."
        ),
        second: outcome(
          "Open the granary",
          `Every family eats well this year. On the empty field ${patron} starts a school for shepherds.`,
          "Little brass measure",
          "The new shepherds have a flock at last. There is room for the sheep in the old granary, but none for the shepherds."
        )
      };
    case "marsh":
      return {
        title: `The Lights Below ${town}`,
        patron,
        hook: `Lanterns are appearing below the marsh water. The ferrymen refuse to cross their reflections.`,
        testimony: "I counted the lights last night. There’s one for every house we moved after the flood, even mine.",
        discovery:
          "A bundle of dry reeds encloses a deed. The lights mark the old property lines. The flood doubled the holdings of the richest families.",
        first: outcome(
          "Restore the old boundaries",
          `The displaced families stake their claims at low tide. ${patron} gives up half a kitchen and gains a neighbour.`,
          "Reed measuring cord",
          "The next flood could wash away the new stakes. The neighbours want a permanent marker above the waterline."
        ),
        second: outcome(
          "Make the marsh common ground",
          `The stakes come down. Half of ${town} turns out to build a raised walkway to the first shared garden.`,
          "Carved willow stake",
          "The builders of the common walkway are sleeping on the planks. Their first garden has already grown enough reeds for a roof."
        )
      };
    case "woodland":
      return {
        title: `The Walking Wood of ${town}`,
        patron,
        hook: `The forest advances one step each night. By next week the old road to ${town} will be gone.`,
        testimony:
          "I cut my initials into a tree the summer my sister left. Today I found them on the inside of our door.",
        discovery:
          "A forester’s ledger records a bargain. Every tree felled for the road was promised a place in town. The forest has come to collect.",
        first: outcome(
          "Plant a street of trees",
          `Roots split the market paving. Under a new arch of leaves ${patron} sees a familiar figure coming up the open road.`,
          "Seed of the first tree",
          "The trees lining the market hide the road from view. The traders ask for a flag above the leaves."
        ),
        second: outcome(
          "Give the road back",
          `The trees stop at the last milestone. ${patron} strings a footbridge between their branches, high enough to see home.`,
          "Knotted bark loop",
          "The footbridge brings travellers back, one at a time. A shelter at its far end would let them wait out a storm."
        )
      };
  }
}

// A second set of local conflicts places the world's named guild or relic at the centre.
export function guildLegend(region: Region, { patron, guild, relic }: Lore, town: string): Legend {
  switch (region) {
    case "winter":
      return {
        title: `The Thin Ice Beneath ${town}`,
        patron,
        hook: `Each winter the ${guild} race sleds across the frozen lake. This year the winning team came back without its driver.`,
        testimony: "I taught my daughter to race. She’d never jump off a moving sled unless somebody needed her.",
        discovery: `A message scratched into the ${relic} says the driver crossed a crack to help a fishing party. Only the race teams can reach them in time.`,
        first: outcome(
          "Send all the teams",
          `The drivers form a rescue line. Everyone makes it across, though the winning sled still sits on the far bank.`,
          "Ice runner’s whistle",
          "The rescued drivers volunteer for a lake watch. They need a signal that stands out in a blizzard."
        ),
        second: outcome(
          "Send one light sled",
          `${patron} makes the crossing alone. By the fourth trip the whole town is pulling the sled in by rope.`,
          "Loop of rescue line",
          "The rescue team has a spare sled and a bolt of canvas. They want to make a shelter for the next stranded driver."
        )
      };
    case "dunes":
      return {
        title: `The Noon Shadow of ${patron}`,
        patron,
        hook: `At noon a shadow falls across ${town}. The ${guild} charge a copper for every minute spent in it.`,
        testimony: "I stitched the first awning from sails. The people who gave me the cloth are standing in the sun.",
        discovery: `An invoice wrapped around the ${relic} shows where the money goes. Every copper pays a well digger on the far caravan route.`,
        first: outcome(
          "Make the shade free",
          `The cloth fills with sleeping families. Each cool evening a few of them take a turn digging the well.`,
          "Square of sailcloth",
          "The volunteer well diggers lose their way coming home at dusk. A flag on the ridge would guide them."
        ),
        second: outcome(
          "Ask the caravans to pay",
          `The caravans buy the shade for everyone on market days. When the well fills, ${patron} folds the toll box into a bucket.`,
          "Copper well token",
          "The drivers offer a strip of the awning to shade people waiting at the new well."
        )
      };
    case "lagoon":
      return {
        title: `The Low Tide Market of ${town}`,
        patron,
        hook: `At low tide a market rises from the sea near ${town}. The ${guild} say the stalls are theirs.`,
        testimony: "I bought a pearl there with a year of my life. When I got home my little boy was taller than me.",
        discovery: `A bottle with the sign of the ${relic} holds all the lost years. Breaking the glass gives them back, but the market and its traders will vanish with the tide.`,
        first: outcome(
          "Break the vessel",
          `The market sinks. ${patron} wakes to a small hand tugging at a sleeve, asking to go fishing again.`,
          "Hollow pearl",
          "After the market sinks, the shore watch sees small lights under the water. They want a way to answer."
        ),
        second: outcome(
          "Trade the pearl back",
          `The boy keeps his years. The traders come ashore to spend theirs, bringing a new market to ${town}.`,
          "Sea glass coin",
          "The traders have given up their lives beneath the tide. Until they learn to build on land, they need a dry place to stay."
        )
      };
    case "basalt":
      return {
        title: `The Cold Kiln of ${town}`,
        patron,
        hook: `Ash has sealed every kiln except one. The ${guild} need roof tiles and the apothecary needs jars. There is fuel for a single firing.`,
        testimony: "I promised my neighbours a roof by morning. My mother is the apothecary.",
        discovery: `A sketch on the ${relic} shows a hollow tile that can hold medicine. It has never survived a firing at full heat.`,
        first: outcome(
          "Try the hollow tile",
          `Half the tiles crack. The rest keep the medicine cool, and the potters sleep under one very good roof.`,
          "Pocket-sized tile",
          "The potters want to raise a flag whenever a firing succeeds so the healers can collect the tiles before nightfall."
        ),
        second: outcome(
          "Fire the jars first",
          `The medicine reaches every doorstep. ${patron} stacks the empty jars upside down over the rafters to shed the rain.`,
          "Ash glaze bead",
          "The medicine has gone out, but the roof tiles are still wet clay. One household is sleeping under a table."
        )
      };
    case "haunted":
      return {
        title: `The Last Portrait of ${patron}`,
        patron,
        hook: `The ${guild} paint a portrait of every newcomer to ${town}. One sitter has stepped out of the frame.`,
        testimony: "It was my face. The other me walked straight home, kissed my dog and put the kettle on.",
        discovery: `The ${relic} is warm with stolen memories. Inside the lining is a note from the portrait asking for a morning of its own.`,
        first: outcome(
          "Give the portrait a day",
          `The two spend a morning picking apples. When the paint dries, the portrait has a sunburn and a smile.`,
          "Painted apple pip",
          "The portrait worries that its borrowed day will be forgotten. It has painted a flag with two faces."
        ),
        second: outcome(
          "Paint a second home",
          `${patron} paints a cottage under the trees. Sometimes a little smoke curls up from the canvas.`,
          "Brush of black pine",
          "Visitors come to see the painted cottage. Its door stays shut, so they need a real roof for the night."
        )
      };
    case "crystal":
      return {
        title: `A Little Night for ${town}`,
        patron,
        hook: `The ${guild} polished the spires until midnight shone like day. Now nobody can sleep.`,
        testimony: "I’ve forgotten what the stars look like. My son thinks they’re a story I made up.",
        discovery: `Held against a spire, the ${relic} casts a perfect shadow. There is enough dark to cover the windows or the sky above the square.`,
        first: outcome(
          "Shade the windows",
          `The town sleeps through sunrise. ${patron} paints a constellation on every shutter.`,
          "Dark glass button",
          "Behind the shaded windows, nobody sees the first frost. The night gardeners ask for a dawn signal."
        ),
        second: outcome(
          "Shade the square",
          `${town} carries its beds outside. A small boy points at a falling star before anyone else sees it.`,
          "Star-cut lens",
          "A family has come from three valleys away to see the stars. They need a shelter beside the darkened square."
        )
      };
    case "pasture":
      return {
        title: `The Whistle of ${town}`,
        patron,
        hook: `A wandering flock has eaten the apples outside ${town}. The ${guild} want the shepherd to pay for the harvest.`,
        testimony: "I left the gate open. The sheep won’t eat those apples unless someone whistles.",
        discovery: `Beside the ${relic} lies a whistle rigged to the weather vane. The keeper wanted the sheep to carry apple seeds to distant pastures.`,
        first: outcome(
          "Share the new orchards",
          `The guild drops the debt in exchange for a share of the saplings. ${patron} names the first tree after a sheep.`,
          "Applewood whistle",
          "The saplings are too small to see above the grass. A bright flag could keep the wandering flock clear."
        ),
        second: outcome(
          "Silence the whistle",
          `The flock stays home. The orchard keeper plants the next valley by hand, with a little help from ${patron}.`,
          "Pouch of apple seeds",
          "The keeper planting the new orchard is a long walk from home. The shepherds offer a spare canvas."
        )
      };
    case "woodland":
      return {
        title: `The Timber Debt of ${town}`,
        patron,
        hook: `The ${guild} have stopped cutting wood. Every fallen trunk speaks the name of someone in ${town}.`,
        testimony: "The last tree called my name in my father’s voice. I was holding the axe.",
        discovery: `Inside a split log, the ${relic} hums with old songs. The trees have kept every lullaby ever sung beneath their branches.`,
        first: outcome(
          "Spare the singing trees",
          `The saws move to the deadwood. ${patron} leads a line of children into the forest to learn the songs.`,
          "Humming acorn",
          "The children keep wandering off in search of new songs. Their parents need a meeting place marked above the ferns."
        ),
        second: outcome(
          "Build a hall of songs",
          `The timbers sing when it rains. On wet evenings the oldest neighbours come to hear their parents again.`,
          "Carved wooden note",
          "Visitors walk for hours to hear the hall sing. They need somewhere to stay until the next rain."
        )
      };
    case "marsh":
      return {
        title: `A Bridge for ${patron}`,
        patron,
        hook: `The only bridge out of ${town} has drifted away. The ${guild} found it three bends upstream, moving against the current.`,
        testimony: "I tied the first reeds myself. I never thought they would take root and start walking.",
        discovery: `Beside the ${relic} is a nest of silver eggs. The bridge is following a school of fish to the spawning pools.`,
        first: outcome(
          "Let the bridge migrate",
          `${patron} rows the children to school for a month. The bridge comes back trailing a thousand silver fry.`,
          "Silver fish hook",
          "The children want to watch for the next migration. A flag would tell the boat crews when the bridge starts to stir."
        ),
        second: outcome(
          "Move the nest to a raft",
          `The raft makes the journey under its own power. The bridge stays, though the planks twitch every spring.`,
          "Braided reed fish",
          "The raft has come back with an unexpected passenger. A marsh warden needs shelter to guard the new nest."
        )
      };
  }
}
