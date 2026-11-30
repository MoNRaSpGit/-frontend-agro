import { categoryCatalog } from "./agro.demo.data";
import { formatCategoryLabel, getMovementDirection } from "./agro.home.shared";
import type { AgroSpecies, AnimalMovementRecord, Establishment, FieldUnit, StockSnapshot } from "./agro.types";

// Resumen de stock (30/11/2026, pedido de Rosendo: "ir al mes de julio y que me
// diga cuantos animales tenia de cada categoria en cada campo"). SOLO LEE: usa
// la misma cuenta que el stock de la app (initialStock + movimientos con
// getMovementDirection), cortada al comienzo y al final del mes elegido.

// Cargas iniciales hasta el 11/08/2026, y septiembre arranca con un saldo en
// negativo (Ave Maria / Frente, -23): confiable desde octubre.
export const STOCK_RELIABLE_SINCE = "2026-10";

const SPECIES_ORDER: AgroSpecies[] = ["vacunos", "ovinos", "equinos"];

export type StockRow = { categoryCode: string; label: string; start: number; end: number };
export type StockGroup = { species: AgroSpecies; rows: StockRow[]; start: number; end: number };
export type FieldStock = { fieldId: string; name: string; groups: StockGroup[] };
export type EstablishmentStock = { establishmentId: string; name: string; total: StockGroup[]; fields: FieldStock[] };

// clave "especie:categoria" -> cantidad al empezar y al terminar el mes
type Balance = Map<string, { start: number; end: number }>;

function addBalance(balance: Balance, key: string, start: number, end: number) {
  const current = balance.get(key) ?? { start: 0, end: 0 };
  balance.set(key, { start: current.start + start, end: current.end + end });
}

function toGroups(balance: Balance): StockGroup[] {
  const groups: StockGroup[] = [];
  for (const species of SPECIES_ORDER) {
    const catalog = categoryCatalog[species] ?? [];
    const position = (code: string) => {
      const index = catalog.findIndex((item) => item.code === code);
      return index === -1 ? catalog.length : index;
    };
    const rows: StockRow[] = [];
    for (const [key, value] of balance.entries()) {
      const [rowSpecies, categoryCode] = key.split(":") as [AgroSpecies, string];
      // Una categoria que estuvo en cero todo el mes no se muestra.
      if (rowSpecies !== species || (value.start === 0 && value.end === 0)) continue;
      const category = catalog.find((item) => item.code === categoryCode);
      rows.push({ categoryCode, label: category ? formatCategoryLabel(category.label) : categoryCode, ...value });
    }
    if (rows.length === 0) continue;
    rows.sort((left, right) => position(left.categoryCode) - position(right.categoryCode));
    groups.push({
      species,
      rows,
      start: rows.reduce((sum, row) => sum + row.start, 0),
      end: rows.reduce((sum, row) => sum + row.end, 0)
    });
  }
  return groups;
}

// endDate null = mes en curso: "como esta hoy" (igual que el stock de la app,
// que suma todos los movimientos).
export function buildStockSummary(input: {
  establishments: Establishment[];
  fields: FieldUnit[];
  movements: AnimalMovementRecord[];
  initialStock: StockSnapshot[];
  startDate: string;
  endDate: string | null;
}): EstablishmentStock[] {
  const { establishments, fields, movements, initialStock, startDate, endDate } = input;
  const byField = new Map<string, Balance>();
  const balanceOf = (fieldId: string) => {
    let balance = byField.get(fieldId);
    if (!balance) {
      balance = new Map();
      byField.set(fieldId, balance);
    }
    return balance;
  };

  for (const item of initialStock) {
    addBalance(balanceOf(item.fieldId), `${item.species}:${item.categoryCode}`, item.quantity, item.quantity);
  }
  for (const movement of movements) {
    if (endDate !== null && movement.date > endDate) continue;
    const signed = getMovementDirection(movement) === "entry" ? movement.quantity : -movement.quantity;
    addBalance(balanceOf(movement.fieldId), `${movement.species}:${movement.categoryCode}`, movement.date < startDate ? signed : 0, signed);
  }

  return establishments.map((establishment) => {
    const total: Balance = new Map();
    const fieldStocks: FieldStock[] = [];
    for (const field of fields) {
      if (field.establishmentId !== establishment.id) continue;
      const balance = byField.get(field.id) ?? new Map();
      // Los traslados entre potreros del mismo establecimiento se anulan solos.
      for (const [key, value] of balance.entries()) addBalance(total, key, value.start, value.end);
      fieldStocks.push({ fieldId: field.id, name: field.name, groups: toGroups(balance) });
    }
    fieldStocks.sort((left, right) => left.name.localeCompare(right.name, "es", { numeric: true }));
    return { establishmentId: establishment.id, name: establishment.name, total: toGroups(total), fields: fieldStocks };
  });
}
