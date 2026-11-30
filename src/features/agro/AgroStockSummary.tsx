import { Fragment, useMemo, useState } from "react";
import { AgroStockCompare } from "./AgroStockCompare";
import { speciesLabels } from "./agro.demo.data";
import { formatShortDate } from "./agro.home.shared";
import {
  addDays,
  buildStockAccount,
  buildStockDetail,
  buildStockSummary,
  STOCK_RELIABLE_SINCE,
  type StockDetailLine,
  type StockGroup
} from "./agro.stockSummary";
import type { AgroSpecies, AnimalMovementRecord, Establishment, FieldUnit, StockSnapshot } from "./agro.types";

type AgroStockSummaryProps = {
  establishments: Establishment[];
  fields: FieldUnit[];
  movements: AnimalMovementRecord[];
  initialStock: StockSnapshot[];
  // "" = todos
  establishmentId: string;
  fieldId: string;
  startDate: string;
  endDate: string;
  monthLabel: string;
  today: string;
};

// Lo que se necesita para abrir el desglose de un "Cambio" (uno solo por vez).
type DetailControl = {
  openKey: string;
  toggle: (key: string) => void;
  getLines: (fieldIds: ReadonlySet<string>, species: AgroSpecies, categoryCode: string | null) => StockDetailLine[];
  // encabezados: cambian segun se mire un mes o "desde una fecha"
  startLabel: string;
  endLabel: string;
  resultLabel: string;
};

type TableScope = { key: string; fieldIds: ReadonlySet<string>; control: DetailControl };

function signed(change: number) {
  return change > 0 ? `+${change}` : `−${Math.abs(change)}`;
}

function formatChange(start: number, end: number) {
  return end === start ? "=" : signed(end - start);
}

type DetailProps = {
  title: string;
  change: string;
  start: number;
  end: number;
  lines: StockDetailLine[];
  control: DetailControl;
  // en la fila Total va solo la cuenta: la lista seria interminable
  showMovements: boolean;
};

function DetailList({ title, change, start, end, lines, control, showMovements }: DetailProps) {
  return (
    <div className="stock-detail">
      <p className="stock-detail-title">
        {title}: <strong>{change}</strong>
      </p>
      <dl className="stock-account">
        <div className="stock-account-edge">
          <dt>{control.startLabel === "Tenia" ? "Tenia" : "Empezo con"}</dt>
          <dd>{start}</dd>
        </div>
        {buildStockAccount(lines).map((item) => (
          <div key={item.concept}>
            <dt>{item.concept}</dt>
            <dd className={item.quantity > 0 ? "tone-positive" : "tone-negative"}>{signed(item.quantity)}</dd>
          </div>
        ))}
        <div className="stock-account-edge">
          <dt>{control.resultLabel}</dt>
          <dd>{end}</dd>
        </div>
      </dl>
      {showMovements ? <p className="stock-detail-subtitle">Movimiento por movimiento</p> : null}
      <ul>
        {(showMovements ? lines : []).map((line) => (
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
  );
}

function TotalRow({ group, scope }: { group: StockGroup; scope: TableScope }) {
  const lines = scope.control.getLines(scope.fieldIds, group.species, null);
  const key = `${scope.key}:${group.species}:total`;
  const isOpen = scope.control.openKey === key && lines.length > 0;
  const change = formatChange(group.start, group.end);
  const name = `Total ${speciesLabels[group.species].toLowerCase()}`;
  return (
    <>
      <tr className="stock-summary-subtotal">
        <td>{name}</td>
        <td>{group.start}</td>
        <td className="stock-summary-end">{group.end}</td>
        <td>
          {lines.length > 0 ? (
            <button
              type="button"
              className="stock-change"
              aria-expanded={isOpen}
              aria-label={`Ver la cuenta de ${name}: ${change}`}
              onClick={() => scope.control.toggle(key)}
            >
              {change}
            </button>
          ) : (
            change
          )}
        </td>
      </tr>
      {isOpen ? (
        <tr className="stock-detail-row">
          <td colSpan={4}>
            <DetailList
              title={name}
              change={change}
              start={group.start}
              end={group.end}
              lines={lines}
              control={scope.control}
              showMovements={false}
            />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function StockTable({ title, groups, scope }: { title?: string; groups: StockGroup[]; scope: TableScope }) {
  return (
    <div className="stock-summary-block">
      {title ? <h3>{title}</h3> : null}
      {groups.length === 0 ? (
        <p className="stock-summary-empty">Sin animales en este periodo.</p>
      ) : (
        <table className="stock-summary-table">
          <thead>
            <tr>
              <th>Categoria</th>
              <th>{scope.control.startLabel}</th>
              <th>{scope.control.endLabel}</th>
              <th>Cambio</th>
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group.species}>
              {group.rows.map((row) => {
                const lines = scope.control.getLines(scope.fieldIds, group.species, row.categoryCode);
                const key = `${scope.key}:${group.species}:${row.categoryCode}`;
                const isOpen = scope.control.openKey === key && lines.length > 0;
                const change = formatChange(row.start, row.end);
                const tone = row.end > row.start ? "tone-positive" : row.end < row.start ? "tone-negative" : "";
                return (
                  <Fragment key={row.categoryCode}>
                    <tr>
                      <td>{row.label}</td>
                      <td>{row.start}</td>
                      <td className="stock-summary-end">{row.end}</td>
                      <td>
                        {lines.length > 0 ? (
                          <button
                            type="button"
                            className={`stock-change ${tone}`}
                            aria-expanded={isOpen}
                            aria-label={`Ver detalle de ${row.label}: ${change}`}
                            onClick={() => scope.control.toggle(key)}
                          >
                            {change}
                          </button>
                        ) : (
                          <span className={tone}>{change}</span>
                        )}
                      </td>
                    </tr>
                    {isOpen ? (
                      <tr className="stock-detail-row">
                        <td colSpan={4}>
                          <DetailList
                            title={row.label}
                            change={change}
                            start={row.start}
                            end={row.end}
                            lines={lines}
                            control={scope.control}
                            showMovements
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
              <TotalRow group={group} scope={scope} />
            </tbody>
          ))}
        </table>
      )}
    </div>
  );
}

// Potrero plegado: se ve el total de animales y al tocarlo, la planilla.
function FieldStockDetails({ name, groups, scope }: { name: string; groups: StockGroup[]; scope: TableScope }) {
  const start = groups.reduce((sum, group) => sum + group.start, 0);
  const end = groups.reduce((sum, group) => sum + group.end, 0);
  return (
    <details className="stock-summary-field">
      <summary>
        <span>Potrero {name}</span>
        <span className="stock-summary-field-total">
          {start} → <strong>{end}</strong>
        </span>
      </summary>
      <StockTable groups={groups} scope={scope} />
    </details>
  );
}

export function AgroStockSummary(props: AgroStockSummaryProps) {
  const { establishments, fields, movements, initialStock, establishmentId, fieldId, startDate, endDate, monthLabel, today } = props;
  const currentMonth = today.slice(0, 7);
  const [openKey, setOpenKey] = useState("");
  // "table" = la planilla de siempre; "compare" = un mes de cada lado.
  const [view, setView] = useState<"table" | "compare">("table");
  const [period, setPeriod] = useState<"month" | "week" | "since">("month");
  const [sinceDate, setSinceDate] = useState(() => addDays(today, -7));

  // Mes completo (el de arriba) o "lo que tenia al terminar tal dia" hasta hoy.
  const byDate = period !== "month";
  const baseDate = period === "week" ? addDays(today, -7) : sinceDate && sinceDate <= today ? sinceDate : today;
  const from = byDate ? addDays(baseDate, 1) : startDate;
  const month = from.slice(0, 7);
  const isCurrent = byDate || month === currentMonth;
  const until = isCurrent ? null : endDate;

  const summary = useMemo(
    () => buildStockSummary({ establishments, fields, movements, initialStock, startDate: from, endDate: until }),
    [establishments, fields, movements, initialStock, from, until]
  );
  const periodMovements = useMemo(
    () => movements.filter((movement) => movement.date >= from && (until === null || movement.date <= until)),
    [movements, from, until]
  );

  const periodPicker = (
    <>
      <label className="period-picker">
        <span>Periodo</span>
        <select value={period} onChange={(event) => setPeriod(event.target.value as "month" | "week" | "since")}>
          <option value="month">Mes completo</option>
          <option value="week">Ultima semana</option>
          <option value="since">Desde una fecha</option>
        </select>
      </label>
      {period === "since" ? (
        <label className="period-picker">
          <span>Desde el dia</span>
          <input type="date" value={sinceDate} max={today} onChange={(event) => setSinceDate(event.target.value)} />
        </label>
      ) : null}
    </>
  );

  const viewSwitch = (
    <div className="stock-view-switch" role="tablist" aria-label="Como verlo">
      <button type="button" className={view === "table" ? "stock-pill active" : "stock-pill"} onClick={() => setView("table")}>
        Planilla
      </button>
      <button type="button" className={view === "compare" ? "stock-pill active" : "stock-pill"} onClick={() => setView("compare")}>
        Comparar
      </button>
    </div>
  );

  if (view === "compare") {
    return (
      <div className="stock-summary">
        {viewSwitch}
        <AgroStockCompare
          establishments={establishments}
          fields={fields}
          movements={movements}
          initialStock={initialStock}
          establishmentId={establishmentId}
          fieldId={fieldId}
          today={today}
        />
      </div>
    );
  }

  if (!byDate && month > currentMonth) {
    return (
      <div className="stock-summary">
        {viewSwitch}
        {periodPicker}
        <p className="stock-summary-notice">{monthLabel} todavia no empezo. Elegi otro mes arriba.</p>
      </div>
    );
  }

  const control: DetailControl = {
    openKey,
    toggle: (key) => setOpenKey((current) => (current === key ? "" : key)),
    getLines: (fieldIds, species, categoryCode) =>
      buildStockDetail({
        establishments,
        fields,
        movements: periodMovements,
        fieldIds,
        species,
        categoryCode,
        startDate: from,
        endDate: until
      }),
    startLabel: byDate ? "Tenia" : "Empezo",
    endLabel: isCurrent ? "Hoy" : "Termino",
    resultLabel: isCurrent ? "Tiene que haber" : "Termino con"
  };
  // La clave lleva el periodo: al cambiarlo, el desglose abierto se cierra solo.
  const scopeFor = (id: string, fieldIds: string[]): TableScope => ({ key: `${from}:${id}`, fieldIds: new Set(fieldIds), control });

  const selected = summary.filter((item) => !establishmentId || item.establishmentId === establishmentId);

  return (
    <div className="stock-summary">
      {viewSwitch}
      {periodPicker}
      <p className="stock-summary-month">
        {byDate ? (
          <>
            Lo que tenia al terminar el <strong>{formatShortDate(baseDate)}</strong> y lo que tiene hoy.
          </>
        ) : (
          <>
            Stock de <strong>{monthLabel}</strong>. El mes y el año se cambian arriba.
          </>
        )}{" "}
        Tocá un número de <strong>Cambio</strong> para ver la cuenta.
      </p>
      {month < STOCK_RELIABLE_SINCE ? (
        <p className="stock-summary-notice">Los datos de este mes pueden estar incompletos: se estaban haciendo las cargas iniciales.</p>
      ) : null}

      {selected.map((establishment) => {
        const oneField = fieldId ? establishment.fields.find((field) => field.fieldId === fieldId) : undefined;
        if (oneField) {
          return (
            <StockTable
              key={establishment.establishmentId}
              title={`${establishment.name} · ${oneField.name}`}
              groups={oneField.groups}
              scope={scopeFor(oneField.fieldId, [oneField.fieldId])}
            />
          );
        }
        const withAnimals = establishment.fields.filter((field) => field.groups.length > 0);
        return (
          <div key={establishment.establishmentId}>
            <StockTable
              title={establishmentId ? `${establishment.name} · total` : establishment.name}
              groups={establishment.total}
              scope={scopeFor(
                establishment.establishmentId,
                establishment.fields.map((field) => field.fieldId)
              )}
            />
            {establishmentId && withAnimals.length > 0 ? (
              <>
                <p className="stock-summary-hint">Tocá un potrero para ver sus categorias.</p>
                {withAnimals.map((field) => (
                  <FieldStockDetails
                    key={field.fieldId}
                    name={field.name}
                    groups={field.groups}
                    scope={scopeFor(field.fieldId, [field.fieldId])}
                  />
                ))}
              </>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
