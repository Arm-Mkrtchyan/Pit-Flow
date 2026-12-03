import type { Cell, Worksheet } from 'exceljs';
import { t, unit } from '../../shared/i18n/t';
import { downloadBlob } from '../export';
import type { CalcInput } from './calc';
import { MONTHS } from './defaults';
import { ceilTrucks, monthName, monthNames, workLabel } from './labels';
import type { TruckCalcResult } from './results';
import type { TruckPlanResult } from './truckPlan';

/*
 * Excel export of the truck calculation: trucks by type and month (required, in service, extra),
 * trucks per flow and type, the volume the fleet does not cover, and the excavators needed and
 * placed per loading place; with the truck plan, the excavator and site of every truck per month.
 */

const HEAD_FILL = 'FFD9E1F2';
const EXTRA_FONT = 'FFC00000';
const months = Array.from({ length: MONTHS }, (_, m) => m);

function styleHeader(ws: Worksheet, row: number, cols: number) {
  for (let c = 1; c <= cols; c++) {
    const cell = ws.getCell(row, c);
    cell.font = { bold: true };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin' },
      bottom: { style: 'thin' },
      left: { style: 'thin' },
      right: { style: 'thin' },
    };
  }
}

const thin = (cell: Cell) => {
  cell.border = {
    top: { style: 'thin' },
    bottom: { style: 'thin' },
    left: { style: 'thin' },
    right: { style: 'thin' },
  };
};

function title(ws: Worksheet, text: string, cols: number) {
  ws.mergeCells(1, 1, 1, cols);
  const cell = ws.getCell(1, 1);
  cell.value = text;
  cell.font = { bold: true, size: 14 };
}

export async function exportTrucksXlsx(
  input: CalcInput,
  result: TruckCalcResult,
  plan: TruckPlanResult | null,
): Promise<void> {
  const { Workbook } = await import('exceljs');
  const wb = new Workbook();
  const names = monthNames();
  const year = input.plan.year;
  const typeName = new Map(input.types.map((k) => [k.id, k.name]));
  const flowName = new Map(input.plan.flows.map((f) => [f.id, f.name]));
  const cols = 3 + MONTHS;

  // 1. Trucks by type and month.
  const ws = wb.addWorksheet(t('trucks.export.sheetSummary'));
  title(ws, t('trucks.export.title', { year }), cols);
  ws.addRow([]);
  const head = ws.addRow([
    t('trucks.col.type'),
    t('trucks.types.col.uses'),
    '',
    ...names,
    t('trucks.col.year'),
  ]);
  styleHeader(ws, head.number, cols + 1);
  for (const k of input.types) {
    const tm = result.byType[k.id] ?? [];
    const extra = months.map((m) =>
      result.shortages
        .filter((s) => s.month === m && s.typeId === k.id)
        .reduce((a, s) => a + (s.extraTrucks ?? 0), 0),
    );
    const required = months.map((m) => ceilTrucks(tm[m]?.required ?? 0));
    if (
      required.every((v) => v === 0) &&
      tm.every((c) => c.available === 0) &&
      extra.every((e) => e === 0)
    )
      continue;
    const lines: Array<[string, number[]]> = [
      [t('trucks.export.required'), required],
      [t('trucks.export.available'), months.map((m) => tm[m]?.available ?? 0)],
      [t('trucks.shortage.col.extra'), extra],
    ];
    lines.forEach(([label, values], i) => {
      const row = ws.addRow([
        i === 0 ? k.name : '',
        i === 0
          ? [
              k.uses.map(workLabel).join(', '),
              k.backupUses.length > 0
                ? t('trucks.backup.short', { uses: k.backupUses.map(workLabel).join(', ') })
                : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : '',
        label,
        ...values,
        i === 1 ? null : Math.max(...values),
      ]);
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        if (c <= cols + 1) thin(cell);
        if (i === 2 && c > 3) cell.font = { color: { argb: EXTRA_FONT }, bold: true };
        if (i === 0 && c <= 3) cell.font = { bold: true };
      });
    });
  }
  ws.getColumn(1).width = 18;
  ws.getColumn(2).width = 22;
  ws.getColumn(3).width = 22;
  for (let c = 4; c <= cols + 1; c++) ws.getColumn(c).width = 9;

  // 2. Trucks per flow and type.
  const wf = wb.addWorksheet(t('trucks.export.sheetFlows'));
  title(wf, t('trucks.export.title', { year }), cols);
  wf.addRow([]);
  const fh = wf.addRow([
    t('trucks.detail.flow'),
    t('trucks.col.type'),
    t('trucks.flows.col.category'),
    ...names,
  ]);
  styleHeader(wf, fh.number, cols);
  const pairs = new Map<string, number[]>();
  for (const a of result.assignments) {
    const key = `${a.flowId}\u0000${a.typeId}`;
    const values = pairs.get(key) ?? months.map(() => 0);
    values[a.month] = (values[a.month] ?? 0) + a.trucks;
    pairs.set(key, values);
  }
  for (const f of input.plan.flows) {
    for (const k of input.types) {
      const values = pairs.get(`${f.id}\u0000${k.id}`);
      if (!values) continue;
      const row = wf.addRow([
        f.name,
        k.name,
        workLabel(f.category),
        ...values.map((v) => (v > 0 ? v : null)),
      ]);
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        if (c <= cols) thin(cell);
        if (c > 3) cell.numFmt = '0.0';
      });
    }
  }
  wf.getColumn(1).width = 48;
  wf.getColumn(2).width = 18;
  wf.getColumn(3).width = 18;

  // 3. Volume not covered.
  const wsh = wb.addWorksheet(t('trucks.export.sheetShortage'));
  const sh = wsh.addRow([
    t('trucks.detail.month'),
    t('trucks.detail.flow'),
    `${t('trucks.shortage.col.tonnes')}, ${unit('t')}`,
    t('trucks.shortage.col.extra'),
    t('trucks.col.type'),
  ]);
  styleHeader(wsh, sh.number, 5);
  for (const s of result.shortages) {
    const row = wsh.addRow([
      monthName(s.month),
      flowName.get(s.flowId) ?? s.flowId,
      Math.round(s.tonnes),
      s.extraTrucks,
      s.typeId !== null ? (typeName.get(s.typeId) ?? s.typeId) : t('trucks.shortage.noType'),
    ]);
    row.getCell(3).numFmt = '#,##0';
    row.eachCell({ includeEmpty: true }, thin);
  }
  [14, 48, 16, 16, 24].forEach((w, i) => (wsh.getColumn(i + 1).width = w));

  // 4. Excavators by loading place: needed and placed (in service) per month.
  const we = wb.addWorksheet(t('trucks.tab.excavators'));
  title(we, t('trucks.excCheck.title'), 2 + MONTHS);
  we.addRow([]);
  const eh = we.addRow([t('trucks.flows.col.place'), '', ...names]);
  styleHeader(we, eh.number, 2 + MONTHS);
  for (const [place, pm] of Object.entries(result.byPlace)) {
    if (!pm.some((c) => c.tonnes > 0 || c.placed > 0)) continue;
    const lines: Array<[string, Array<number | null>, string]> = [
      [`${t('trucks.flows.tonnes')}, ${unit('t')}`, pm.map((c) => Math.round(c.tonnes)), '#,##0'],
      [
        t('trucks.export.required'),
        pm.map((c) => (c.required === null ? null : ceilTrucks(c.required))),
        '0',
      ],
      [t('trucks.excTab.placedInService'), pm.map((c) => c.placed), '0'],
    ];
    lines.forEach(([label, values, fmt], i) => {
      const row = we.addRow([i === 0 ? place : '', label, ...values]);
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        if (c <= 2 + MONTHS) thin(cell);
        if (c > 2) cell.numFmt = fmt;
        if (i === 0 && c === 1) cell.font = { bold: true };
        const pmc = pm[c - 3];
        if (i === 1 && pmc && c > 2 && pmc.tonnes > 0 && pmc.capacity < pmc.tonnes - 1e-6) {
          cell.font = { color: { argb: EXTRA_FONT }, bold: true };
        }
      });
    });
  }
  we.getColumn(1).width = 30;
  we.getColumn(2).width = 22;
  for (let c = 3; c <= 2 + MONTHS; c++) we.getColumn(c).width = 11;

  // 5. Truck plan: excavator and site of every truck in every month.
  if (plan) {
    const unitName = new Map(input.excavatorUnits.map((u) => [u.id, u.name]));
    const wp = wb.addWorksheet(t('trucks.export.sheetPlan'));
    title(wp, t('trucks.export.planTitle', { year }), 2 + MONTHS);
    wp.addRow([]);
    const ph = wp.addRow([t('trucks.fleet.col.garage'), t('trucks.col.type'), ...names]);
    styleHeader(wp, ph.number, 2 + MONTHS);
    for (const truck of input.fleet) {
      const cells = (plan.trucks[truck.id] ?? []).map((c) => {
        if (c.status !== 'work') return t(`trucks.plan.${c.status}`);
        const loader =
          c.loaderId !== null
            ? (unitName.get(c.loaderId) ?? c.loaderId)
            : t('trucks.plan.unplaced');
        const flows = c.flows
          .map((f) => `${flowName.get(f.flowId) ?? f.flowId} ${Math.round(f.share * 100)} %`)
          .join('; ');
        return `${loader} — ${c.place ?? ''}\n${flows}`;
      });
      const row = wp.addRow([
        truck.garageNo || truck.serial || truck.id,
        truck.typeId !== null ? (typeName.get(truck.typeId) ?? '') : '',
        ...cells,
      ]);
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        if (c > 2 + MONTHS) return;
        thin(cell);
        cell.alignment = { vertical: 'top', wrapText: true };
      });
    }
    wp.getColumn(1).width = 14;
    wp.getColumn(2).width = 16;
    for (let c = 3; c <= 2 + MONTHS; c++) wp.getColumn(c).width = 30;
  }

  const out = await wb.xlsx.writeBuffer();
  downloadBlob(
    new Blob([out], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${t('page.trucks')} ${year}.xlsx`,
  );
}
