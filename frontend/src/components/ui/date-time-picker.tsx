"use client";

import { useMemo, useState } from "react";
import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function parseLocalValue(value: string): { year: number; month: number; day: number; hour: number; minute: number } | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
  };
}

function formatLocalValue(year: number, month: number, day: number, hour: number, minute: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`;
}

function formatDisplay(value: string): string {
  const parsed = parseLocalValue(value);
  if (!parsed) return "";
  const d = new Date(parsed.year, parsed.month, parsed.day, parsed.hour, parsed.minute);
  if (Number.isNaN(d.getTime())) return value;
  const datePart = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const timePart = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  return `${datePart} · ${timePart}`;
}

export function DateTimePicker({
  id,
  value,
  onChange,
  placeholder = "Pick date & time",
  defaultHour = 23,
  defaultMinute = 59,
  className,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  defaultHour?: number;
  defaultMinute?: number;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const parsed = useMemo(() => parseLocalValue(value), [value]);
  const today = useMemo(() => new Date(), []);

  const [viewYear, setViewYear] = useState<number>(() => parsed?.year ?? today.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => parsed?.month ?? today.getMonth());

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) {
      const base = parseLocalValue(value);
      setViewYear(base?.year ?? today.getFullYear());
      setViewMonth(base?.month ?? today.getMonth());
    }
    setOpen(nextOpen);
  };

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const cells: Array<number | null> = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const selectedHour = parsed?.hour ?? defaultHour;
  const selectedMinute = parsed?.minute ?? defaultMinute;
  const isPm = selectedHour >= 12;
  const hour12 = selectedHour % 12 === 0 ? 12 : selectedHour % 12;

  const pickDay = (day: number) => {
    onChange(formatLocalValue(viewYear, viewMonth, day, selectedHour, selectedMinute));
  };

  const pickPreset = (offsetDays: number) => {
    const target = new Date();
    target.setDate(target.getDate() + offsetDays);
    const next = formatLocalValue(
      target.getFullYear(),
      target.getMonth(),
      target.getDate(),
      parsed ? selectedHour : defaultHour,
      parsed ? selectedMinute : defaultMinute,
    );
    setViewYear(target.getFullYear());
    setViewMonth(target.getMonth());
    onChange(next);
  };

  const updateTime = (nextHour24: number, nextMinute: number) => {
    const base = parsed ?? {
      year: viewYear,
      month: viewMonth,
      day: today.getDate(),
    };
    onChange(formatLocalValue(base.year, base.month, base.day, nextHour24, nextMinute));
  };

  const prevMonth = () => {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const display = formatDisplay(value);

  return (
    <div className={cn("inline-flex items-center gap-1.5", className)}>
      <PopoverPrimitive.Root open={open} onOpenChange={handleOpenChange}>
        <PopoverPrimitive.Trigger
          id={id}
          type="button"
          className={cn(
            "inline-flex h-9 min-w-52 items-center gap-2 rounded-md border border-input bg-background px-3 text-left text-sm shadow-xs outline-none transition-colors hover:bg-muted/40 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
            display ? "text-foreground" : "text-muted-foreground",
          )}
        >
          <Calendar className="size-3.5 shrink-0 text-[#2434E0]" aria-hidden />
          <span className="flex-1 truncate tabular-nums">{display || placeholder}</span>
        </PopoverPrimitive.Trigger>

        <PopoverPrimitive.Portal>
          <PopoverPrimitive.Positioner side="bottom" align="end" sideOffset={6} className="z-50 outline-none">
            <PopoverPrimitive.Popup className="w-76 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg outline-none">
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {[
                  { label: "Tomorrow", days: 1 },
                  { label: "+3 days", days: 3 },
                  { label: "+1 week", days: 7 },
                  { label: "+2 weeks", days: 14 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => pickPreset(preset.days)}
                    className="rounded-md border border-border bg-background px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:border-[#2434E0]/40 hover:text-foreground"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center justify-between border-t border-border/60 pt-2.5 pb-2">
                <button
                  type="button"
                  onClick={prevMonth}
                  aria-label="Previous month"
                  className="grid size-7 place-items-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground"
                >
                  <ChevronLeft className="size-4" />
                </button>
                <span className="text-xs font-semibold text-foreground">
                  {MONTHS[viewMonth]} {viewYear}
                </span>
                <button
                  type="button"
                  onClick={nextMonth}
                  aria-label="Next month"
                  className="grid size-7 place-items-center rounded-md border border-border bg-background text-muted-foreground hover:text-foreground"
                >
                  <ChevronRight className="size-4" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] font-medium text-muted-foreground">
                {WEEKDAYS.map((wd) => (
                  <div key={wd} className="py-1">
                    {wd}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
                {cells.map((day, idx) => {
                  if (day === null) return <div key={`empty-${idx}`} />;
                  const isSelected =
                    parsed?.year === viewYear && parsed?.month === viewMonth && parsed?.day === day;
                  const isToday =
                    today.getFullYear() === viewYear &&
                    today.getMonth() === viewMonth &&
                    today.getDate() === day;

                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => pickDay(day)}
                      className={cn(
                        "grid h-8 w-full place-items-center rounded-md text-xs tabular-nums transition-colors",
                        isSelected
                          ? "bg-[#2434E0] font-semibold text-white"
                          : isToday
                            ? "border border-[#2434E0]/50 font-semibold text-foreground hover:bg-muted"
                            : "text-foreground hover:bg-muted",
                      )}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3 flex items-center justify-between gap-2 border-t border-border/60 pt-2.5">
                <div className="flex items-center gap-1.5 text-xs">
                  <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                  <select
                    aria-label="Hour"
                    value={hour12}
                    onChange={(e) => {
                      const h12 = Number(e.target.value);
                      const h24 = isPm ? (h12 === 12 ? 12 : h12 + 12) : h12 === 12 ? 0 : h12;
                      updateTime(h24, selectedMinute);
                    }}
                    className="h-7 rounded border border-input bg-background px-1.5 text-xs tabular-nums outline-none"
                  >
                    {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
                      <option key={h} value={h}>
                        {pad2(h)}
                      </option>
                    ))}
                  </select>
                  <span className="text-muted-foreground">:</span>
                  <select
                    aria-label="Minute"
                    value={selectedMinute}
                    onChange={(e) => updateTime(selectedHour, Number(e.target.value))}
                    className="h-7 rounded border border-input bg-background px-1.5 text-xs tabular-nums outline-none"
                  >
                    {[0, 15, 30, 45, 59].includes(selectedMinute) ? null : (
                      <option value={selectedMinute}>{pad2(selectedMinute)}</option>
                    )}
                    {[0, 15, 30, 45, 59].map((m) => (
                      <option key={m} value={m}>
                        {pad2(m)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => updateTime(isPm ? selectedHour - 12 : selectedHour + 12, selectedMinute)}
                    className="h-7 rounded border border-input bg-background px-2 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    {isPm ? "PM" : "AM"}
                  </button>
                </div>

                <Button type="button" size="xs" onClick={() => setOpen(false)}>
                  Done
                </Button>
              </div>
            </PopoverPrimitive.Popup>
          </PopoverPrimitive.Positioner>
        </PopoverPrimitive.Portal>
      </PopoverPrimitive.Root>

      {value ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label="Clear date"
          onClick={() => onChange("")}
        >
          <X className="size-3.5" />
        </Button>
      ) : null}
    </div>
  );
}
