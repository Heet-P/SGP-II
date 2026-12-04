"use client";

import { Drawer } from "vaul";

import { Button, Icon } from "@/components/ui";

/** Right-hand sheet used by every panel in the client app (add, society, pitch, settings). */
export default function Panel({ open, onClose, title, description, badge, width = 480, footer, children }: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  badge?: React.ReactNode;
  width?: number;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Drawer.Root direction="right" open={open} onOpenChange={(o) => !o && onClose()}>
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-40 bg-black/15" />
        <Drawer.Content
          className="fixed top-2 right-2 bottom-2 z-50 flex max-w-[calc(100vw-16px)] outline-none"
          style={{ width, "--initial-transform": "calc(100% + 8px)" } as React.CSSProperties}>
          <div className="flex h-full w-full flex-col overflow-hidden rounded-2xl bg-surface shadow-pop">
            <div className="flex items-start justify-between gap-4 px-6 pt-6 pb-4">
              <div className="min-w-0">
                {badge}
                <Drawer.Title className="mt-1 truncate text-[20px] font-semibold tracking-tight">{title}</Drawer.Title>
                {description && <Drawer.Description className="mt-0.5 text-[13px] text-muted">{description}</Drawer.Description>}
              </div>
              <Drawer.Close asChild>
                <Button variant="ghost" size="sm" aria-label="Close"><Icon.close /></Button>
              </Drawer.Close>
            </div>
            <div className="flex-1 overflow-y-auto px-6 pb-6">{children}</div>
            {footer && <div className="flex items-center justify-between gap-2 border-t border-line px-6 py-3">{footer}</div>}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

/** Small coloured chip for a chance band, a stage or a plan status. */
export function Chip({ color, children }: { color?: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md bg-subtle px-1.5 py-0.5 text-[11px] font-medium text-ink">
      {color && <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: color }} />}
      {children}
    </span>
  );
}

/** Form field label wrapper shared by the add-society and settings forms. */
export function Field({ label, hint, error, className, children }: {
  label: string;
  hint?: string;
  /** Shown in place of the hint when the value can't be used. */
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={className ?? "block"}>
      <span className="mb-1.5 block text-[12px] text-muted">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-[11px] text-red-700">{error}</span>
        : hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "h-9 w-full rounded-lg bg-subtle px-3 text-[14px] outline-none placeholder:text-faint focus:ring-2 focus:ring-sun/40";

export function NumberInput({ value, onChange, step = 1, unit, min = 0 }: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  unit?: string;
  min?: number;
}) {
  return (
    <div className="flex h-9 items-center rounded-lg bg-subtle pr-3 focus-within:ring-2 focus-within:ring-sun/40">
      <input type="number" min={min} step={step} value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
        className="h-full w-full min-w-0 bg-transparent px-3 text-[14px] tabular-nums outline-none" />
      {unit && <span className="shrink-0 text-[12px] text-faint">{unit}</span>}
    </div>
  );
}

export function Select({ value, options, onChange }: { value: string; options: string[]; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}
      className="h-9 w-full rounded-lg bg-subtle px-2.5 text-[14px] outline-none focus:ring-2 focus:ring-sun/40">
      {options.map((o) => <option key={o}>{o}</option>)}
    </select>
  );
}
