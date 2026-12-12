import type { SettlementCount } from "./terrain";

export function totals(rows: SettlementCount[]) {
  return rows.reduce(
    (sum, row) => {
      sum.cities += Number(row.type === "City");
      sum.population += row.population;
      sum.roofs += row.roofs;
      sum.villagers += row.villagers;
      sum.farms += row.farms;
      return sum;
    },
    { cities: 0, population: 0, roofs: 0, villagers: 0, farms: 0 }
  );
}

export function peoplePerRoof(row: SettlementCount) {
  return row.roofs ? Math.round((row.population / row.roofs) * 10) / 10 : null;
}

export function censusCSV(rows: SettlementCount[]) {
  const header =
    "ID,Settlement,Type,Map X,Map Y,Population estimate,Building tiles,Villager markers,Farm plots,People per building tile";
  return `${[
    header,
    ...rows.map(row => {
      const label = row.name.replace(/^([\s]*[=+@-])/, "'$1").replaceAll('"', '""');
      return [
        row.id,
        `"${label}"`,
        row.type,
        row.x,
        row.z,
        row.population,
        row.roofs,
        row.villagers,
        row.farms,
        peoplePerRoof(row)
      ].join(",");
    })
  ].join("\r\n")}\r\n`;
}
