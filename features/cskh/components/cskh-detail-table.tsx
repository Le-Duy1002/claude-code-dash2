"use client"

import * as React from "react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

import {
  CSKH_GROUPS,
  CSKH_TOTAL,
  aov,
  closeRate,
  dailyMetrics,
  formatMoney,
  formatPct,
  sumMetrics,
  type CskhCustomer,
  type CskhMetrics,
  type CskhPeriod,
  type CskhReport,
  type CskhViewExtra,
} from "../types"
import {
  AddClosedButton,
  AddClosedDialog,
  AddViewsPopover,
  type AddClosedTarget,
} from "./cskh-add-cell"
import { CskhCustomerTable } from "./cskh-customer-list"
import {
  PeriodExpandButtons,
  PeriodLabelCell,
  periodRowClass,
  usePeriodTree,
} from "./period-tree"

const METRIC_COLS: { key: string; label: string }[] = [
  { key: "viewed", label: "Khách xem" },
  { key: "closed", label: "Khách chốt" },
  { key: "price", label: "Giá bản luận" },
  { key: "paid", label: "Đã trả" },
  { key: "aov", label: "AOV" },
  { key: "rate", label: "Tỉ lệ chốt" },
]

/** column index → opens that group's customers for the row's period */
const OPENS_CUSTOMERS = new Set([1, 2, 3])

/**
 * A soft tint per column group so each person's six columns read as one
 * block. Duy, Thương and Quyến match their colours on the Lịch làm grid; Hà
 * is green there, which Kỳ already has here, so Hà gets lime.
 */
type GroupTone = {
  /** group name header */
  head: string
  /** metric-name header row — tinted text, a bit more fill, a rule below */
  label: string
  /** month / grand-total rows */
  sub: string
  /** body cells */
  cell: string
  /** the thick divider on the group's left edge */
  edge: string
}

const GROUP_TONES: Record<string, GroupTone> = {
  [CSKH_TOTAL]: {
    head: "bg-muted text-foreground",
    label: "bg-muted text-foreground/85 border-b-foreground/30",
    sub: "bg-muted/70",
    cell: "bg-muted/40",
    edge: "border-l-foreground/25",
  },
  duy: {
    head: "bg-sky-100 text-sky-900 dark:bg-sky-500/20 dark:text-sky-200",
    label:
      "bg-sky-100/70 text-sky-800 border-b-sky-400/60 dark:bg-sky-500/15 dark:text-sky-300 dark:border-b-sky-400/40",
    sub: "bg-sky-50 dark:bg-sky-500/10",
    cell: "bg-sky-50/60 dark:bg-sky-500/5",
    edge: "border-l-sky-400/70 dark:border-l-sky-400/50",
  },
  ky: {
    head: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200",
    label:
      "bg-emerald-100/70 text-emerald-800 border-b-emerald-400/60 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-b-emerald-400/40",
    sub: "bg-emerald-50 dark:bg-emerald-500/10",
    cell: "bg-emerald-50/60 dark:bg-emerald-500/5",
    edge: "border-l-emerald-400/70 dark:border-l-emerald-400/50",
  },
  thang: {
    head: "bg-amber-100 text-amber-900 dark:bg-amber-500/20 dark:text-amber-200",
    label:
      "bg-amber-100/70 text-amber-800 border-b-amber-400/60 dark:bg-amber-500/15 dark:text-amber-300 dark:border-b-amber-400/40",
    sub: "bg-amber-50 dark:bg-amber-500/10",
    cell: "bg-amber-50/60 dark:bg-amber-500/5",
    edge: "border-l-amber-400/70 dark:border-l-amber-400/50",
  },
  thuong: {
    head: "bg-pink-100 text-pink-900 dark:bg-pink-500/20 dark:text-pink-200",
    label:
      "bg-pink-100/70 text-pink-800 border-b-pink-400/60 dark:bg-pink-500/15 dark:text-pink-300 dark:border-b-pink-400/40",
    sub: "bg-pink-50 dark:bg-pink-500/10",
    cell: "bg-pink-50/60 dark:bg-pink-500/5",
    edge: "border-l-pink-400/70 dark:border-l-pink-400/50",
  },
  ha: {
    head: "bg-lime-100 text-lime-900 dark:bg-lime-500/20 dark:text-lime-200",
    label:
      "bg-lime-100/70 text-lime-800 border-b-lime-400/60 dark:bg-lime-500/15 dark:text-lime-300 dark:border-b-lime-400/40",
    sub: "bg-lime-50 dark:bg-lime-500/10",
    cell: "bg-lime-50/60 dark:bg-lime-500/5",
    edge: "border-l-lime-400/70 dark:border-l-lime-400/50",
  },
  quyen: {
    head: "bg-violet-100 text-violet-900 dark:bg-violet-500/20 dark:text-violet-200",
    label:
      "bg-violet-100/70 text-violet-800 border-b-violet-400/60 dark:bg-violet-500/15 dark:text-violet-300 dark:border-b-violet-400/40",
    sub: "bg-violet-50 dark:bg-violet-500/10",
    cell: "bg-violet-50/60 dark:bg-violet-500/5",
    edge: "border-l-violet-400/70 dark:border-l-violet-400/50",
  },
}

function toneOf(group: string): GroupTone {
  return GROUP_TONES[group] ?? GROUP_TONES[CSKH_TOTAL]
}

/** thin divider between metric columns, thick tinted one at a group's edge */
function dividerClass(group: string, index: number): string {
  return index === 0
    ? cn("border-l-2", toneOf(group).edge)
    : "border-l border-l-border/70"
}

type OpenCell = { group: string; period: CskhPeriod }

/** What the "+" of a staff's Khách xem / Khách chốt cell needs. */
type CellAdders = {
  closedTrackedFrom: string | null
  viewExtras: CskhViewExtra[]
  onViewExtraAdded: (extra: CskhViewExtra) => void
  onViewExtraRemoved: (id: string) => void
  onAddClosed: (target: AddClosedTarget) => void
}

function MetricCells({
  period,
  sums,
  onOpen,
  strong,
  adders,
}: {
  period: CskhPeriod
  sums: Record<string, CskhMetrics>
  onOpen: (cell: OpenCell) => void
  /** a month / grand-total row — a little more tint */
  strong?: boolean
  /** shows the "+"; the Tổng cả kỳ row goes without */
  adders?: CellAdders
}) {
  const addCell = (group: string, column: number, m: CskhMetrics) => {
    if (!adders || group === CSKH_TOTAL || !m.tracked) return null
    if (column === 1) {
      return (
        <AddClosedButton
          onClick={() => adders.onAddClosed({ staffKey: group, period })}
        />
      )
    }
    if (column !== 0) return null
    const firstDay = period.dates[0]
    const trackedFrom = adders.closedTrackedFrom ?? firstDay
    return (
      <AddViewsPopover
        staffKey={group}
        period={period}
        minDate={firstDay > trackedFrom ? firstDay : trackedFrom}
        viewExtras={adders.viewExtras}
        onAdded={adders.onViewExtraAdded}
        onRemoved={adders.onViewExtraRemoved}
      />
    )
  }

  return (
    <>
      {CSKH_GROUPS.map((g) => {
        const m = sums[g.key]
        const cells: React.ReactNode[] = [
          // a staff's khách xem starts with tracking (see `dailyMetrics`)
          g.key === CSKH_TOTAL || m.tracked ? m.viewed : "—",
          m.closedKnown ? m.closed : "—",
          m.tracked ? formatMoney(m.price) : "—",
          formatMoney(m.paid),
          formatMoney(aov(m)),
          formatPct(closeRate(m)),
        ]
        // the customer list exists from tracking on, and for any payment
        const clickable = m.tracked || m.paid > 0
        return cells.map((cell, i) => (
          <td
            key={`${g.key}-${i}`}
            className={cn(
              "px-2 py-1.5 text-right whitespace-nowrap tabular-nums",
              dividerClass(g.key, i),
              strong ? toneOf(g.key).sub : toneOf(g.key).cell
            )}
          >
            {addCell(g.key, i, m)}
            {clickable && OPENS_CUSTOMERS.has(i) ? (
              <button
                type="button"
                onClick={() => onOpen({ group: g.key, period })}
                title="Bấm để xem / nhập khách chốt, giá bản luận, tiền đã trả"
                className="rounded px-1 underline decoration-dotted underline-offset-2 hover:bg-muted hover:decoration-solid"
              >
                {cell}
              </button>
            ) : (
              cell
            )}
          </td>
        ))
      })}
    </>
  )
}

/** One staff's (or everyone's) customers for one period, editable. */
function PeriodCustomersDialog({
  report,
  cell,
  onClose,
  onCustomerChange,
  onCustomerRemoved,
}: {
  report: CskhReport
  cell: OpenCell | null
  onClose: () => void
  onCustomerChange: (next: CskhCustomer) => void
  onCustomerRemoved: (id: string) => void
}) {
  const customers = React.useMemo(() => {
    if (!cell) return []
    const dates = new Set(cell.period.dates)
    return report.customers.filter(
      (c) =>
        (cell.group === CSKH_TOTAL || c.staffKey === cell.group) &&
        (dates.has(c.closedDate) || c.payments.some((p) => dates.has(p.date)))
    )
  }, [report.customers, cell])
  const groupName = CSKH_GROUPS.find((g) => g.key === cell?.group)?.name ?? ""

  return (
    <Dialog open={cell != null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-5xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {groupName} · {cell?.period.label}
          </DialogTitle>
          <DialogDescription>
            Khách chốt và khách trả tiền trong khoảng này. Nhập giá bản luận ở
            ô giá; bấm ô Đã trả để thêm lần nhận tiền (chọn ngày nhận, khách
            chốt trả hay trả nợ). Bảng tự cộng lại.
          </DialogDescription>
        </DialogHeader>
        {customers.length ? (
          <CskhCustomerTable
            customers={customers}
            onChange={onCustomerChange}
            onRemoved={onCustomerRemoved}
          />
        ) : (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            Không có khách chốt hay khoản trả tiền nào trong khoảng này.
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}

/**
 * Thống kê chi tiết: one row per month, week and day over the selected range
 * (months sum their weeks, weeks their days), with the six metrics for the
 * total and for each staff side by side. Khách chốt / giá / đã trả cells open
 * that staff's customers for the row's period to enter prices and payments;
 * the "+" of a staff's Khách xem / Khách chốt adds what Pancake can't see.
 */
export function CskhDetailTable({
  report,
  onCustomerChange,
  onCustomerRemoved,
  onViewExtraAdded,
  onViewExtraRemoved,
}: {
  report: CskhReport
  onCustomerChange: (next: CskhCustomer) => void
  onCustomerRemoved: (id: string) => void
  onViewExtraAdded: (extra: CskhViewExtra) => void
  onViewExtraRemoved: (id: string) => void
}) {
  const daily = React.useMemo(() => dailyMetrics(report), [report])
  const { tree, rows, expanded, toggle, expandAll, collapseAll } =
    usePeriodTree(report.dates)
  const [openCell, setOpenCell] = React.useState<OpenCell | null>(null)
  const [addClosed, setAddClosed] = React.useState<AddClosedTarget | null>(null)
  const adders: CellAdders = {
    closedTrackedFrom: report.closedTrackedFrom,
    viewExtras: report.viewExtras,
    onViewExtraAdded,
    onViewExtraRemoved,
    onAddClosed: setAddClosed,
  }

  const grand: CskhPeriod = {
    id: "all",
    level: "month",
    label: "Tổng cả kỳ",
    dates: report.dates,
    children: [],
  }

  return (
    <div className="flex flex-col gap-2">
      <PeriodExpandButtons
        onExpandAll={expandAll}
        onCollapseAll={collapseAll}
      />

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b bg-muted/50">
              <th
                rowSpan={2}
                className="sticky left-0 z-10 min-w-44 border-b-2 border-b-foreground/30 bg-muted px-3 py-2 text-left font-semibold"
              >
                Thời gian
              </th>
              {CSKH_GROUPS.map((g) => (
                <th
                  key={g.key}
                  colSpan={METRIC_COLS.length}
                  className={cn(
                    "px-2 py-1.5 text-center text-sm font-semibold",
                    dividerClass(g.key, 0),
                    toneOf(g.key).head
                  )}
                >
                  {g.name}
                </th>
              ))}
            </tr>
            <tr>
              {CSKH_GROUPS.map((g) =>
                METRIC_COLS.map((c, i) => (
                  <th
                    key={`${g.key}-${c.key}`}
                    className={cn(
                      "border-b-2 px-2 py-2 text-right font-semibold whitespace-nowrap",
                      dividerClass(g.key, i),
                      toneOf(g.key).label
                    )}
                  >
                    {c.label}
                  </th>
                ))
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ node, depth }) => (
              <tr key={node.id} className={periodRowClass(node)}>
                <PeriodLabelCell
                  node={node}
                  depth={depth}
                  expanded={expanded.has(node.id)}
                  onToggle={() => toggle(node.id)}
                />
                <MetricCells
                  period={node}
                  sums={sumMetrics(daily, node.dates)}
                  onOpen={setOpenCell}
                  strong={node.level === "month"}
                  adders={adders}
                />
              </tr>
            ))}
          </tbody>
          {tree.length > 1 ? (
            <tfoot>
              <tr className="border-t-2 bg-muted/50 font-semibold">
                <td className="sticky left-0 z-10 bg-muted px-3 py-1.5">
                  Tổng cả kỳ
                </td>
                <MetricCells
                  period={grand}
                  sums={sumMetrics(daily, report.dates)}
                  onOpen={setOpenCell}
                  strong
                />
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      <PeriodCustomersDialog
        report={report}
        cell={openCell}
        onClose={() => setOpenCell(null)}
        onCustomerChange={onCustomerChange}
        onCustomerRemoved={onCustomerRemoved}
      />
      <AddClosedDialog
        target={addClosed}
        closedTrackedFrom={report.closedTrackedFrom}
        onClose={() => setAddClosed(null)}
        onCustomerChange={onCustomerChange}
      />
    </div>
  )
}
