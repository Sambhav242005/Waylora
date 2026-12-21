import type { Region } from "./blueprint";
import { guildLegend, type Legend, type Lore, outcome } from "./legends";

const crossings: Record<Region, string> = {
  winter: "the glacier pass",
  dunes: "the salt flats",
  lagoon: "the shallows",
  basalt: "the ash fields",
  haunted: "the abandoned quarter",
  crystal: "the glass ridge",
  pasture: "the hay meadows",
  marsh: "the reed beds",
  woodland: "the old forest"
};

export function tradeLegend(region: Region, lore: Lore, town: string): Legend | undefined {
  const { patron, guild, relic, trade } = lore;
  const crossing = crossings[region];
  switch (trade) {
    case "routes":
      return {
        title: `The Blank Mile of ${town}`,
        patron,
        hook: `On every chart drawn by ${patron}, an inch of blank paper interrupts the road through ${crossing}. The ${guild} want the missing mile filled in.`,
        testimony:
          "A family took me in when I lost my way. I promised them that no map of mine would ever lead an army to their door.",
        discovery: `Held to the light, the blank paper reveals six wells. Only the sixth is marked with a family crest. Caravans have begun to run dry on the long road round.`,
        first: outcome(
          "Chart the five public wells",
          `${patron} measures the journey in buckets of water. The new charts get every caravan through, though the last well is now only a short walk from the road.`,
          "Waterproof route card",
          "The family need someone to watch for riders who stray beyond the fifth well."
        ),
        second: outcome(
          "Trust the road to local guides",
          `The chart stays blank. The family raise their first guest’s walking stick above the door, and ${patron} leads the first caravan in person.`,
          "Carved guide’s staff",
          "Late arrivals have to wait until a guide is free. A shelter would give them a place to sleep."
        )
      };
    case "music":
      return {
        title: `The Early Bells of ${town}`,
        patron,
        hook: `Every time the warning bell rings in ${town}, ${patron} hears it an hour early. Today the sound has gone on without a break.`,
        testimony:
          "That bell was made to warn us of danger. I never thought it would be our own hands pulling the rope.",
        discovery: `A rehearsal score from the ${guild} calls for a hundred bells at dusk. A note warns that the sound will shake the old tower apart.`,
        first: outcome(
          "Cut the tower rope",
          `${patron} hears the future go quiet. The tower survives. The children on the back row hum the missing part all the way home.`,
          "Braided bell cord",
          "The town has lost its loudest alarm. The night watch need a flag that can be seen from the far fields."
        ),
        second: outcome(
          "Move the concert outside",
          `All hundred bells play out on ${crossing}. The tower stands, and strangers on the road hear a concert meant for the court.`,
          "Pocket tuning fork",
          "Travellers keep returning to the concert ground. The musicians want them to have a roof on wet nights."
        )
      };
    case "gardens":
      return {
        title: `${patron}’s Pocket Orchard`,
        patron,
        hook: `${patron} has brought the last seed of a wandering orchard to ${town}. By morning it will have chosen its own patch of earth.`,
        testimony:
          "My grandmother followed that orchard all her life. Wherever she stopped to eat a pear, a tree grew the next morning.",
        discovery: `A pressed leaf lies beside the ${relic}. The veins form a map of ${crossing}. Each year the trees retrace the footsteps of whoever planted them.`,
        first: outcome(
          "Plant it on the town square",
          `${patron} walks a hundred circles round the square. Every household has fruit, but the old orchard road is bare.`,
          "Pearwood whistle",
          "The trees edge closer to the houses each spring. The gardeners need a lookout to spot the first moving root."
        ),
        second: outcome(
          "Carry it along the old road",
          `It takes ${patron} all summer to make the journey. Next spring the people of ${town} walk a mile to breakfast under the branches.`,
          "Pressed silver leaf",
          "The first pickers leave before dawn. A shelter on the orchard road would save them the long walk in the dark."
        )
      };
    case "workshop":
      return {
        title: `The Night Shift of ${town}`,
        patron,
        hook: `While ${patron} sleeps, the tools in the workshop finish every order in ${town}. The apprentices have nothing left to learn.`,
        testimony:
          "I wanted one night off. Now I lie awake listening to my tools make things I haven’t thought of yet.",
        discovery: `A tiny impression of the ${relic} marks each tool. An old contract promises the workshop a year’s labour in exchange for its owner’s next invention.`,
        first: outcome(
          "Break the contract",
          `The tools fall still. The ${guild} take half the orders, and ${patron} teaches the apprentices to make a new kind of hinge.`,
          "Brass folding hinge",
          "The two workshops need a way to signal when one of them has spare hands."
        ),
        second: outcome(
          "Give the tools their invention",
          `${patron} designs a tool that can teach. At dawn every apprentice finds a little wooden hand patiently demonstrating the first stitch.`,
          "Wooden teaching hand",
          "The travelling apprentices have filled every bed in town. Their teachers ask for a roadside shelter."
        )
      };
    case "watch":
      return {
        title: `The Gate That Knew ${patron}`,
        patron,
        hook: `The gate of ${town} opens for anyone who sounds like ${patron}. A crowd outside has been practising the same greeting all night.`,
        testimony:
          "That was my mother’s greeting. I taught it to the gate the day I took the watch. I never taught it to a stranger.",
        discovery: `A letter from the ${guild} lists twenty families stranded beyond ${crossing}. Someone inside the walls has been coaching them through a crack in the stone.`,
        first: outcome(
          "Teach the gate every name",
          `${patron} spends the night at the gate. At sunrise each family hears a voice in the stone welcome them by name.`,
          "Lettered gate tile",
          "New arrivals now wait for their names to be recorded. A watch flag would call a scribe to the gate."
        ),
        second: outcome(
          "Take the gate off its hinges",
          `The families walk straight in. ${patron} turns the door into a long supper table. The old voice still asks late guests for a greeting.`,
          "Oak table peg",
          "The people who sleep in the open gatehouse want to make a proper refuge for the next families."
        )
      };
    case "water":
      if (region === "marsh") return guildLegend(region, lore, town);
      return {
        title: `The Dawn Ferry from ${town}`,
        patron,
        hook: `Every dawn an empty ferry crosses ${crossing} without touching the ground. Today ${patron} found a passenger list with the names of everyone in ${town}.`,
        testimony:
          "I know that boat by the patch on the bow. My brother took it out to look for a new home. He never came back.",
        discovery: `A ticket tucked under the ${relic} promises a passage to good land. In small print on the back, the ${guild} have signed away the return journey.`,
        first: outcome(
          "Keep the ferry moored",
          `The boat strains at its rope. At first light a second rope comes flying from the far bank, with a letter from ${patron}’s brother tied to it.`,
          "Ferry rope bracelet",
          "The two banks can exchange letters if someone keeps a lookout for the rope each morning."
        ),
        second: outcome(
          "Open the crossing to volunteers",
          `A handful of families set off. As the ferry vanishes, ${patron} sees a familiar figure on the other side, waving a patched sail.`,
          "One-way ferry token",
          "Families gather at the landing the night before each departure. They need a dry place to say goodbye."
        )
      };
  }
}
