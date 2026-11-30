import { categoryCatalog } from "./agro.demo.data";
import { formatCategoryLabel, getMovementDirection, isInitialStockLoad } from "./agro.home.shared";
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

// Desglose del "Cambio" (30/11/2026): los movimientos del mes que explican por
// que una categoria subio o bajo, en un potrero o en el establecimiento.
export type StockDetailLine = { id: string; date: string; text: string; quantity: number; notes: string };

export function buildStockDetail(input: {
  establishments: Establishment[];
  fields: FieldUnit[];
  movements: AnimalMovementRecord[];
  // potreros que entran en la cuenta (uno, o todos los del establecimiento)
  fieldIds: ReadonlySet<string>;
  species: AgroSpecies;
  categoryCode: string;
  startDate: string;
  endDate: string | null;
}): StockDetailLine[] {
  const { establishments, fields, movements, fieldIds, species, categoryCode, startDate, endDate } = input;
  const inMonth = (movement: AnimalMovementRecord) => movement.date >= startDate && (endDate === null || movement.date <= endDate);
  const byId = new Map(movements.map((movement) => [movement.id, movement]));
  const fieldById = new Map(fields.map((field) => [field.id, field]));
  const wholeEstablishment = fieldIds.size > 1;

  // El otro potrero de un traslado; si es de otro establecimiento se dice cual.
  const place = (otherFieldId: string, ownFieldId: string) => {
    const other = fieldById.get(otherFieldId);
    if (!other) return "otro potrero";
    if (other.establishmentId === fieldById.get(ownFieldId)?.establishmentId) return `potrero ${other.name}`;
    const establishment = establishments.find((item) => item.id === other.establishmentId);
    return `${establishment?.name ?? "otro establecimiento"} (potrero ${other.name})`;
  };

  const categoryName = (code: string) => {
    const category = (categoryCatalog[species] ?? []).find((item) => item.code === code);
    return category ? formatCategoryLabel(category.label) : code;
  };

  const describe = (movement: AnimalMovementRecord) => {
    const pair = movement.pairedTransferMovementId ? byId.get(movement.pairedTransferMovementId) : undefined;
    switch (movement.kind) {
      case "purchase":
        return "Compra";
      case "sale":
        return "Venta";
      case "birth":
        return "Nacimiento";
      case "death":
        return "Muerte";
      case "shortage":
        return "Faltante";
      case "transfer_out":
        return pair ? `Traslado a ${place(pair.fieldId, movement.fieldId)}` : "Traslado (salida)";
      case "transfer_in":
        return pair ? `Traslado desde ${place(pair.fieldId, movement.fieldId)}` : "Traslado (entrada)";
      case "transfer_internal":
        return "Traslado interno";
      case "category_change_out":
        return pair ? `Pasaron a ${categoryName(pair.categoryCode)}` : "Cambio de categoria (salida)";
      case "category_change_in":
        return pair ? `Vinieron de ${categoryName(pair.categoryCode)}` : "Cambio de categoria (entrada)";
      case "correction_in":
      case "correction_out":
      case "correction":
        return "Correccion de stock";
      default:
        return isInitialStockLoad(movement) ? "Carga inicial" : "Ajuste";
    }
  };

  return movements
    .filter((movement) => {
      if (!fieldIds.has(movement.fieldId) || movement.species !== species || movement.categoryCode !== categoryCode || !inMonth(movement)) {
        return false;
      }
      if (!wholeEstablishment || (movement.kind !== "transfer_in" && movement.kind !== "transfer_out")) return true;
      // En el total, un traslado entre potreros propios no cambia nada: se saca
      // solo si sus dos mitades se anulan de verdad dentro de este mismo mes.
      const pair = movement.pairedTransferMovementId ? byId.get(movement.pairedTransferMovementId) : undefined;
      const cancels =
        pair !== undefined &&
        pair.kind !== movement.kind &&
        pair.pairedTransferMovementId === movement.id &&
        fieldIds.has(pair.fieldId) &&
        pair.species === species &&
        pair.categoryCode === categoryCode &&
        pair.quantity === movement.quantity &&
        inMonth(pair);
      return !cancels;
    })
    .sort((left, right) => left.date.localeCompare(right.date))
    .map((movement) => {
      const field = fieldById.get(movement.fieldId);
      const text = describe(movement);
      return {
        id: movement.id,
        date: movement.date,
        text: wholeEstablishment && field ? `${text} · en ${field.name}` : text,
        quantity: getMovementDirection(movement) === "entry" ? movement.quantity : -movement.quantity,
        notes: movement.notes.trim()
      };
    });
}
