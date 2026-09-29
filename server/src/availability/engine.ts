export type TableOption = {
  id: string;
  label: string;
  capacity: number;
};

export function intervalOverlaps(aStart: Date, aEnd: Date, bStart: Date, bEnd: Date): boolean {
  return aStart < bEnd && aEnd > bStart;
}

export function candidateTableCombinations(tables: TableOption[], partySize: number, maxTables = 3): TableOption[][] {
  const active = [...tables].sort((a, b) => a.capacity - b.capacity);
  const results: TableOption[][] = [];

  function search(start: number, combo: TableOption[], capacity: number) {
    if (capacity >= partySize) {
      results.push(combo);
      return;
    }
    if (combo.length >= maxTables) return;
    for (let index = start; index < active.length; index += 1) {
      search(index + 1, [...combo, active[index]!], capacity + active[index]!.capacity);
    }
  }

  search(0, [], 0);
  return results.sort((a, b) => totalCapacity(a) - totalCapacity(b) || a.length - b.length);
}

function totalCapacity(tables: TableOption[]) {
  return tables.reduce((sum, table) => sum + table.capacity, 0);
}
