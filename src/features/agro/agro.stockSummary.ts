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
export type StockDetailLine = { id: string; date: string; text: string; quantity: number; notes: string; concept: string };

export function buildStockDetail(input: {
  establishments: Establishment[];
  fields: FieldUnit[];
  movements: AnimalMovementRecord[];
  // potreros que entran en la cuenta (uno, o todos los del establecimiento)
  fieldIds: ReadonlySet<string>;
  species: AgroSpecies;
  // null = todas las categorias de la especie (fila "Total")
  categoryCode: string | null;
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
      if (!fieldIds.has(movement.fieldId) || movement.species !== species || !inMonth(movement)) return false;
      if (categoryCode !== null && movement.categoryCode !== categoryCode) return false;
      // Lo que no cambia el numero que se esta mirando: un traslado entre
      // potreros propios (en el total del establecimiento) y un cambio de
      // categoria (en el total de la especie). Se saca solo si sus dos mitades
      // se anulan de verdad dentro de este mismo periodo.
      const isTransfer = movement.kind === "transfer_in" || movement.kind === "transfer_out";
      const isCategoryChange = movement.kind === "category_change_in" || movement.kind === "category_change_out";
      if (!(isTransfer && wholeEstablishment) && !(isCategoryChange && categoryCode === null)) return true;
      const pair = movement.pairedTransferMovementId ? byId.get(movement.pairedTransferMovementId) : undefined;
      const cancels =
        pair !== undefined &&
        pair.kind !== movement.kind &&
        pair.pairedTransferMovementId === movement.id &&
        fieldIds.has(pair.fieldId) &&
        pair.species === species &&
        (categoryCode === null || pair.categoryCode === categoryCode) &&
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
        notes: movement.notes.trim(),
        concept: conceptOf(movement)
      };
    });
}

// Renglones de la cuenta, en el orden en que se leen: primero lo que suma.
const ACCOUNT_ORDER = [
  "Carga inicial",
  "Nacieron",
  "Compras",
  "Entraron por traslado",
  "Entraron por cambio de categoria",
  "Correcciones a favor",
  "Muertes",
  "Ventas",
  "Salieron por traslado",
  "Salieron por cambio de categoria",
  "Faltantes",
  "Correcciones en contra",
  "Ajustes"
];

function conceptOf(movement: AnimalMovementRecord) {
  switch (movement.kind) {
    case "birth":
      return "Nacieron";
    case "purchase":
      return "Compras";
    case "transfer_in":
      return "Entraron por traslado";
    case "category_change_in":
      return "Entraron por cambio de categoria";
    case "correction_in":
      return "Correcciones a favor";
    case "death":
      return "Muertes";
    case "sale":
      return "Ventas";
    case "transfer_out":
    case "transfer_internal":
      return "Salieron por traslado";
    case "category_change_out":
      return "Salieron por cambio de categoria";
    case "shortage":
      return "Faltantes";
    case "correction_out":
    case "correction":
      return "Correcciones en contra";
    default:
      return isInitialStockLoad(movement) ? "Carga inicial" : "Ajustes";
  }
}

// La "cuenta corriente" de animales: lo que entro y salio, sumado por motivo.
// Tenia + la suma de estos renglones = lo que tiene que haber.
export function buildStockAccount(lines: StockDetailLine[]) {
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.concept, (totals.get(line.concept) ?? 0) + line.quantity);
  return ACCOUNT_ORDER.filter((concept) => totals.has(concept)).map((concept) => ({ concept, quantity: totals.get(concept)! }));
}

// Dia siguiente a una fecha "YYYY-MM-DD" (sin husos horarios de por medio).
export function addDays(date: string, days: number) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
}

// Primer mes con datos (el cierre de julio es lo mas viejo que se puede comparar).
const STOCK_FIRST_MONTH = "2026-07";

// Meses "YYYY-MM" desde el primero con datos hasta el actual.
export function listStockMonths(currentMonth: string) {
  const months: string[] = [];
  let month = STOCK_FIRST_MONTH;
  while (month <= currentMonth) {
    months.push(month);
    month = addDays(`${month}-28`, 7).slice(0, 7);
  }
  return months;
}

// Suma las planillas de varios potreros (uno, un establecimiento o todos).
export function mergeStockGroups(lists: StockGroup[][]) {
  const balance: Balance = new Map();
  for (const groups of lists) {
    for (const group of groups) {
      for (const row of group.rows) addBalance(balance, `${group.species}:${row.categoryCode}`, row.start, row.end);
    }
  }
  return toGroups(balance);
}
