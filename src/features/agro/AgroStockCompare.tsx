import { useMemo, useState } from "react";
import { speciesLabels } from "./agro.demo.data";
import { formatShortDate, formatYearMonth, getMonthDateRange } from "./agro.home.shared";
import {
  addDays,
  buildStockAccount,
  buildStockDetail,
  buildStockSummary,
  listStockMonths,
  mergeStockGroups,
  STOCK_RELIABLE_SINCE,
  type StockDetailLine,
  type StockRow
} from "./agro.stockSummary";
import type { AgroSpecies, AnimalMovementRecord, Establishment, FieldUnit, StockSnapshot } from "./agro.types";

// Vista "Comparar" del Resumen de stock (30/11/2026, boceto C): un mes de cada
// lado y, al tocar la diferencia, de donde sale. SOLO LEE.

type AgroStockCompareProps = {
  establishments: Establishment[];
  fields: FieldUnit[];
  movements: AnimalMovementRecord[];
  initialStock: StockSnapshot[];
  // "" = todos
  establishmentId: string;
  fieldId: string;
  today: string;
};

const SPECIES_ICONS: Record<AgroSpecies, string> = { vacunos: "🐄", ovinos: "🐑", equinos: "🐎" };
// Hasta tantos movimientos se muestran directo; si son mas, a pedido.
const DIRECT_MOVEMENTS = 4;

function signed(change: number) {
  return change > 0 ? `+${change}` : `−${Math.abs(change)}`;
}

function monthEnd(month: string) {
  return getMonthDateRange(month.slice(0, 4), month.slice(5, 7)).endDate;
}

function ChangePanel({ row, lines }: { row: StockRow; lines: StockDetailLine[] }) {
  const [showAll, setShowAll] = useState(false);
  const change = row.end - row.start;
  const title =
    change < 0
      ? `¿Dónde están los ${-change} que faltan?`
      : change > 0
        ? `¿De dónde salen los ${change} de más?`
        : "Entradas y salidas que se compensan";
  const visible = showAll || lines.length <= DIRECT_MOVEMENTS;

  return (
    <div className={change < 0 ? "stock-compare-panel is-down" : "stock-compare-panel"}>
      <h4>{title}</h4>
      <dl className="stock-account">
        {buildStockAccount(lines).map((item) => (
          <div key={item.concept}>
            <dt>{item.concept}</dt>
            <dd className={item.quantity > 0 ? "tone-positive" : "tone-negative"}>{signed(item.quantity)}</dd>
          </div>
        ))}
      </dl>
      {visible ? (
        <div className="stock-detail">
          <ul>
            {lines.map((line) => (
              <li key={line.id}>
                <span className="stock-detail-date">{formatShortDate(line.date)}</span>
                <span className="stock-detail-text">
                  {line.text}
                  {line.notes ? <small>{line.notes}</small> : null}
                </span>
                <span className={line.quantity > 0 ? "stock-detail-qty tone-positive" : "stock-detail-qty tone-negative"}>
                  {signed(line.quantity)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <button type="button" className="stock-compare-more" onClick={() => setShowAll(true)}>
          Ver los {lines.length} movimientos
        </button>
      )}
    </div>
  );
}

export function AgroStockCompare(props: AgroStockCompareProps) {
  const { establishments, fields, movements, initialStock, establishmentId, fieldId, today } = props;
  const currentMonth = today.slice(0, 7);
  const months = useMemo(() => listStockMonths(currentMonth), [currentMonth]);
  const [beforeChoice, setBefore] = useState(() => months[months.length - 2] ?? currentMonth);
  const [afterChoice, setAfter] = useState(currentMonth);
  const [species, setSpecies] = useState<AgroSpecies>("vacunos");
  const [openKey, setOpenKey] = useState("");

  // La izquierda siempre es un mes anterior al de la derecha.
  const before = beforeChoice;
  const after = afterChoice > before ? afterChoice : currentMonth;
  const isCurrent = after === currentMonth;
  const from = addDays(monthEnd(before), 1);
  const until = isCurrent ? null : monthEnd(after);

  // Potreros que se estan mirando: uno, los de un establecimiento o todos.
  const scope = useMemo(() => {
    const establishment = establishments.find((item) => item.id === establishmentId);
    const field = fields.find((item) => item.id === fieldId);
    const list = field ? [field] : fields.filter((item) => !establishmentId || item.establishmentId === establishmentId);
    const name = establishment ? (field ? `${establishment.name} · ${field.name}` : establishment.name) : "Todos los establecimientos";
    return { name, ids: new Set(list.map((item) => item.id)) };
  }, [establishments, fields, establishmentId, fieldId]);

  const groups = useMemo(() => {
    const summary = buildStockSummary({ establishments, fields, movements, initialStock, startDate: from, endDate: until });
    return mergeStockGroups(summary.flatMap((item) => item.fields.filter((field) => scope.ids.has(field.fieldId)).map((field) => field.groups)));
  }, [establishments, fields, movements, initialStock, from, until, scope]);

  const periodMovements = useMemo(
    () => movements.filter((movement) => movement.date >= from && (until === null || movement.date <= until)),
    [movements, from, until]
  );

  const group = groups.find((item) => item.species === species) ?? groups[0];
  const linesOf = (categoryCode: string) =>
    group
      ? buildStockDetail({
          establishments,
          fields,
          movements: periodMovements,
          fieldIds: scope.ids,
          species: group.species,
          categoryCode,
          startDate: from,
          endDate: until
        })
      : [];

  return (
    <div className="stock-compare">
      <h3>{scope.name}</h3>

      {groups.length > 1 ? (
        <div className="stock-compare-species" role="tablist" aria-label="Especie">
          {groups.map((item) => (
            <button
              key={item.species}
              type="button"
              className={item.species === group?.species ? "stock-pill active" : "stock-pill"}
              onClick={() => setSpecies(item.species)}
            >
              {speciesLabels[item.species]}
            </button>
          ))}
        </div>
      ) : null}

      <div className="stock-compare-split">
        <div className="stock-compare-side is-before">
          <select aria-label="Mes anterior" value={before} onChange={(event) => {
              setBefore(event.target.value);
              setOpenKey("");
            }}>
            {months.slice(0, -1).map((month) => (
              <option key={month} value={month}>
                {formatYearMonth(month)}
              </option>
            ))}
          </select>
          <small>como termino el mes</small>
          <strong>{group?.start ?? 0}</strong>
          <span>animales</span>
        </div>
        <div className="stock-compare-side is-after">
          <select aria-label="Mes siguiente" value={after} onChange={(event) => {
              setAfter(event.target.value);
              setOpenKey("");
            }}>
            {months
              .filter((month) => month > before)
              .map((month) => (
                <option key={month} value={month}>
                  {formatYearMonth(month)}
                </option>
              ))}
          </select>
          <small>{isCurrent ? "hoy" : "como termino el mes"}</small>
          <strong>{group?.end ?? 0}</strong>
          <span>
            animales{" "}
            {group && group.end !== group.start ? (
              <b className={group.end > group.start ? "tone-positive" : "tone-negative"}>{signed(group.end - group.start)}</b>
            ) : null}
          </span>
        </div>
      </div>

      {/* El cierre de septiembre ya es confiable (es con lo que empieza octubre). */}
      {addDays(monthEnd(before), 1).slice(0, 7) < STOCK_RELIABLE_SINCE ? (
        <p className="stock-summary-notice">Los datos de {formatYearMonth(before)} pueden estar incompletos.</p>
      ) : null}

      {!group ? <p className="stock-summary-empty">Sin animales en estos meses.</p> : null}

      {group?.rows.map((row) => {
        const lines = linesOf(row.categoryCode);
        const key = `${before}:${after}:${establishmentId}:${fieldId}:${group.species}:${row.categoryCode}`;
        const isOpen = openKey === key && lines.length > 0;
        const change = row.end - row.start;
        const tone = change > 0 ? "tone-positive" : change < 0 ? "tone-negative" : "stock-compare-same";
        const label = change === 0 ? "igual" : signed(change);
        const max = Math.max(Math.abs(row.start), Math.abs(row.end), 1);
        const width = (value: number) => `${(Math.max(value, 0) / max) * 100}%`;
        return (
          <div key={row.categoryCode} className="stock-compare-category">
            <div className="stock-compare-name">
              <span>
                <span aria-hidden="true">{group.species === "vacunos" && row.categoryCode === "1" ? "🐂" : SPECIES_ICONS[group.species]} </span>
                {row.label}
              </span>
              {lines.length > 0 ? (
                <button
                  type="button"
                  className={`stock-compare-badge ${tone}`}
                  aria-expanded={isOpen}
                  aria-label={`Ver de donde sale: ${row.label} ${label}`}
                  onClick={() => setOpenKey(isOpen ? "" : key)}
                >
                  {label} ›
                </button>
              ) : (
                <span className={`stock-compare-badge is-static ${tone}`}>{label}</span>
              )}
            </div>
            <div className="stock-compare-bars">
              <div className="stock-compare-bar is-before">
                <i style={{ width: width(row.start) }} />
                <b>{row.start}</b>
              </div>
              <div className="stock-compare-bar is-after">
                <i style={{ width: width(row.end) }} />
                <b>{row.end}</b>
              </div>
            </div>
            {isOpen ? <ChangePanel key={key} row={row} lines={lines} /> : null}
          </div>
        );
      })}

      {group ? <p className="stock-compare-hint">Tocá la diferencia para ver de dónde sale.</p> : null}
    </div>
  );
}
