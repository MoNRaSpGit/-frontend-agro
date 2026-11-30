import { describe, expect, it } from "vitest";
import { addDays, buildStockAccount, buildStockDetail, buildStockSummary, listStockMonths, mergeStockGroups } from "./agro.stockSummary";
import type { AnimalMovementRecord, Establishment, FieldUnit } from "./agro.types";

const establishments: Establishment[] = [{ id: "e1", name: "La Morocha" } as Establishment];
const fields = [
  { id: "a", establishmentId: "e1", name: "A", hectares: 1, notes: "" },
  { id: "b", establishmentId: "e1", name: "B", hectares: 1, notes: "" }
] as FieldUnit[];

function movement(kind: AnimalMovementRecord["kind"], fieldId: string, quantity: number, date: string, notes = "") {
  return { id: `${kind}-${fieldId}-${date}`, kind, fieldId, establishmentId: "e1", species: "vacunos", categoryCode: "1", quantity, date, notes } as AnimalMovementRecord;
}

const movements = [
  movement("adjustment", "a", 30, "2026-08-05", "Carga inicial: base"),
  movement("purchase", "a", 25, "2026-09-10"),
  movement("transfer_out", "a", 5, "2026-09-12"),
  movement("transfer_in", "b", 5, "2026-09-12"),
  movement("death", "a", 1, "2026-10-02")
];

function run(startDate: string, endDate: string | null) {
  return buildStockSummary({ establishments, fields, movements, initialStock: [], startDate, endDate })[0]!;
}

describe("resumen de stock", () => {
  it("muestra con cuanto empezo y termino el mes, por potrero y en total", () => {
    const result = run("2026-09-01", "2026-09-30");
    expect(result.total[0]).toMatchObject({ start: 30, end: 55 });
    expect(result.fields[0]!.groups[0]).toMatchObject({ start: 30, end: 50 });
    expect(result.fields[1]!.groups[0]).toMatchObject({ start: 0, end: 5 });
  });

  it("el cierre de un mes es el comienzo del siguiente", () => {
    expect(run("2026-10-01", null).total[0]).toMatchObject({ start: 55, end: 54 });
  });

  it("no muestra categorias sin animales en todo el mes", () => {
    expect(run("2026-07-01", "2026-07-31").total).toEqual([]);
  });
});

describe("desglose del cambio", () => {
  const paired = [
    movements[0]!,
    { ...movement("transfer_out", "a", 5, "2026-09-12"), id: "out", pairedTransferMovementId: "in" },
    { ...movement("transfer_in", "b", 5, "2026-09-12"), id: "in", pairedTransferMovementId: "out" },
    movement("sale", "a", 2, "2026-09-20", "al remate")
  ];
  const detail = (fieldIds: string[]) =>
    buildStockDetail({
      establishments,
      fields,
      movements: paired,
      fieldIds: new Set(fieldIds),
      species: "vacunos",
      categoryCode: "1",
      startDate: "2026-09-01",
      endDate: "2026-09-30"
    });

  it("en el potrero muestra el traslado diciendo a donde fue", () => {
    expect(detail(["a"]).map((line) => [line.text, line.quantity])).toEqual([
      ["Traslado a potrero B", -5],
      ["Venta", -2]
    ]);
  });

  it("en el total no muestra los traslados entre potreros propios", () => {
    expect(detail(["a", "b"]).map((line) => [line.text, line.quantity, line.notes])).toEqual([["Venta · en A", -2, "al remate"]]);
  });
});

describe("cuenta de animales", () => {
  const list = [
    movement("birth", "a", 4, "2026-09-02"),
    movement("sale", "a", 10, "2026-09-03"),
    movement("death", "a", 2, "2026-09-04"),
    { ...movement("category_change_out", "a", 3, "2026-09-05"), id: "co", pairedTransferMovementId: "ci" },
    { ...movement("category_change_in", "a", 3, "2026-09-05"), id: "ci", categoryCode: "2", pairedTransferMovementId: "co" }
  ];
  const lines = (categoryCode: string | null) =>
    buildStockDetail({ establishments, fields, movements: list, fieldIds: new Set(["a"]), species: "vacunos", categoryCode, startDate: "2026-09-01", endDate: null });

  it("suma por motivo, primero lo que entra", () => {
    expect(buildStockAccount(lines("1"))).toEqual([
      { concept: "Nacieron", quantity: 4 },
      { concept: "Muertes", quantity: -2 },
      { concept: "Ventas", quantity: -10 },
      { concept: "Salieron por cambio de categoria", quantity: -3 }
    ]);
  });

  it("en el total de la especie los cambios de categoria no cuentan", () => {
    expect(buildStockAccount(lines(null)).map((item) => item.concept)).toEqual(["Nacieron", "Muertes", "Ventas"]);
  });

  it("suma dias cruzando meses", () => {
    expect(addDays("2026-11-30", 1)).toBe("2026-12-01");
    expect(addDays("2026-11-03", -7)).toBe("2026-10-27");
  });
});

describe("comparar meses", () => {
  it("arma los meses desde octubre (el primero confiable), pasando de año", () => {
    expect(listStockMonths("2026-11")).toEqual(["2026-10", "2026-11"]);
    expect(listStockMonths("2027-02").slice(-3)).toEqual(["2026-12", "2027-01", "2027-02"]);
  });

  it("suma los potreros elegidos igual que el total del establecimiento", () => {
    const result = run("2026-09-01", "2026-09-30");
    expect(mergeStockGroups(result.fields.map((field) => field.groups))).toEqual(result.total);
  });
});
