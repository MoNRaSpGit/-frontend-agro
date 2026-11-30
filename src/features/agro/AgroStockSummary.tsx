import { Fragment, useMemo, useState } from "react";
import { speciesLabels } from "./agro.demo.data";
import { formatShortDate } from "./agro.home.shared";
import { buildStockDetail, buildStockSummary, STOCK_RELIABLE_SINCE, type StockDetailLine, type StockGroup } from "./agro.stockSummary";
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
  getLines: (fieldIds: ReadonlySet<string>, species: AgroSpecies, categoryCode: string) => StockDetailLine[];
};

type TableScope = { key: string; fieldIds: ReadonlySet<string>; control: DetailControl };

function signed(change: number) {
  return change > 0 ? `+${change}` : `−${Math.abs(change)}`;
}

function formatChange(start: number, end: number) {
  return end === start ? "=" : signed(end - start);
}

function DetailList({ title, change, lines }: { title: string; change: string; lines: StockDetailLine[] }) {
  return (
    <div className="stock-detail">
      <p className="stock-detail-title">
        {title}: <strong>{change}</strong>
      </p>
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
  );
}

function StockTable({ title, groups, endLabel, scope }: { title?: string; groups: StockGroup[]; endLabel: string; scope: TableScope }) {
  return (
    <div className="stock-summary-block">
      {title ? <h3>{title}</h3> : null}
      {groups.length === 0 ? (
        <p className="stock-summary-empty">Sin animales este mes.</p>
      ) : (
        <table className="stock-summary-table">
          <thead>
            <tr>
              <th>Categoria</th>
              <th>Empezo</th>
              <th>{endLabel}</th>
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
                          <DetailList title={row.label} change={change} lines={lines} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
              <tr className="stock-summary-subtotal">
                <td>Total {speciesLabels[group.species].toLowerCase()}</td>
                <td>{group.start}</td>
                <td className="stock-summary-end">{group.end}</td>
                <td>{formatChange(group.start, group.end)}</td>
              </tr>
            </tbody>
          ))}
        </table>
      )}
    </div>
  );
}

// Potrero plegado: se ve el total de animales y al tocarlo, la planilla.
function FieldStockDetails({ name, groups, endLabel, scope }: { name: string; groups: StockGroup[]; endLabel: string; scope: TableScope }) {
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
      <StockTable groups={groups} endLabel={endLabel} scope={scope} />
    </details>
  );
}

export function AgroStockSummary(props: AgroStockSummaryProps) {
  const { establishments, fields, movements, initialStock, establishmentId, fieldId, startDate, endDate, monthLabel, today } = props;
  const month = startDate.slice(0, 7);
  const currentMonth = today.slice(0, 7);
  const isCurrent = month === currentMonth;
  const [openKey, setOpenKey] = useState("");

  const summary = useMemo(
    () => buildStockSummary({ establishments, fields, movements, initialStock, startDate, endDate: isCurrent ? null : endDate }),
    [establishments, fields, movements, initialStock, startDate, endDate, isCurrent]
  );
  const monthMovements = useMemo(
    () => movements.filter((movement) => movement.date >= startDate && (isCurrent || movement.date <= endDate)),
    [movements, startDate, endDate, isCurrent]
  );

  if (month > currentMonth) {
    return <p className="stock-summary-notice">{monthLabel} todavia no empezo. Elegi otro mes arriba.</p>;
  }

  const control: DetailControl = {
    openKey,
    toggle: (key) => setOpenKey((current) => (current === key ? "" : key)),
    getLines: (fieldIds, species, categoryCode) =>
      buildStockDetail({
        establishments,
        fields,
        movements: monthMovements,
        fieldIds,
        species,
        categoryCode,
        startDate,
        endDate: isCurrent ? null : endDate
      })
  };
  // La clave lleva el mes: al cambiarlo, el desglose abierto se cierra solo.
  const scopeFor = (id: string, fieldIds: string[]): TableScope => ({ key: `${month}:${id}`, fieldIds: new Set(fieldIds), control });

  const endLabel = isCurrent ? "Hoy" : "Termino";
  const selected = summary.filter((item) => !establishmentId || item.establishmentId === establishmentId);

  return (
    <div className="stock-summary">
      <p className="stock-summary-month">
        Stock de <strong>{monthLabel}</strong>. El mes y el año se cambian arriba. Tocá un número de <strong>Cambio</strong> para ver
        por que subio o bajo.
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
              endLabel={endLabel}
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
              endLabel={endLabel}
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
                    endLabel={endLabel}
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
