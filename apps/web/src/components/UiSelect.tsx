import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Select,
  SelectContent,
  SelectEmpty,
  SelectInput,
  SelectItem,
  SelectItemIndicator,
  SelectItemText,
  SelectList,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";

export interface UiSelectOption {
  value: string;
  label: string;
  meta?: string;
  dotColor?: string;
  danger?: boolean;
  separatorBefore?: boolean;
  keywords?: string[];
}

interface UiSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: UiSelectOption[];
  ariaLabel?: string;
  placeholder?: string;
  size?: "sm" | "md";
  active?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
}

const EMPTY_SENTINEL = "__msync_empty__";

function encodeVal(v: string): string {
  return v === "" ? EMPTY_SENTINEL : v;
}

function decodeVal(v: string): string {
  return v === EMPTY_SENTINEL ? "" : v;
}

/** Lower score = better match (exact > prefix > word-prefix > substring > keyword prefix > keyword substring). */
function scoreOptionMatch(opt: UiSelectOption, q: string): number {
  const label = (opt.label || "").toLowerCase();
  if (label === q) return 0;
  if (label.startsWith(q)) return 1;
  if (label.split(/[\s\-_/]+/).some((w) => w.startsWith(q))) return 2;
  if (label.includes(q)) return 3;
  const kws = opt.keywords || [];
  for (const kw of kws) {
    const low = kw.toLowerCase();
    if (low === q) return 4;
    if (low.startsWith(q)) return 5;
  }
  for (const kw of kws) {
    if (kw.toLowerCase().includes(q)) return 6;
  }
  return 99;
}

export function UiSelect({
  value,
  onChange,
  options,
  ariaLabel,
  placeholder,
  size = "md",
  active = false,
  disabled = false,
  fullWidth = false,
  searchable = false,
  searchPlaceholder,
  emptyText,
  className = "",
}: UiSelectProps) {
  const [open, setOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const contentRef = useRef<HTMLDivElement | null>(null);
  const selectedOpt = options.find((o) => o.value === value);

  // Close the floating popup when the page scrolls outside the dropdown list
  // so it never detaches and floats over unrelated content.
  useEffect(() => {
    if (!open) return;
    const handleScroll = (ev: Event) => {
      const target = ev.target as Node | null;
      if (target && contentRef.current && contentRef.current.contains(target)) {
        return;
      }
      setOpen(false);
    };
    window.addEventListener("scroll", handleScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [open]);

  const orderedOptions = useMemo(() => {
    if (!searchable) return options;
    const q = searchQuery.trim().toLowerCase();
    if (!q) return options;
    return options
      .map((opt, idx) => ({ opt, idx, score: scoreOptionMatch(opt, q) }))
      .sort((a, b) => a.score - b.score || a.idx - b.idx)
      .map((entry) => entry.opt);
  }, [options, searchable, searchQuery]);

  const keywordsMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const opt of options) {
      if (opt.keywords && opt.keywords.length > 0) {
        map.set(encodeVal(opt.value), opt.keywords);
      }
    }
    return map;
  }, [options]);

  const renderItems = () =>
    orderedOptions.map((opt) => (
      <React.Fragment key={opt.value || EMPTY_SENTINEL}>
        {opt.separatorBefore && !searchQuery.trim() && (
          <SelectSeparator className="ui-select-sep" />
        )}
        <SelectItem
          value={encodeVal(opt.value)}
          label={opt.label}
          className={(state) =>
            [
              "ui-select-item",
              state.highlighted ? "is-highlighted" : "",
              state.selected ? "is-selected" : "",
              opt.danger ? "is-danger" : "",
            ]
              .filter(Boolean)
              .join(" ")
          }
        >
          <span className="ui-select-item-main">
            {opt.dotColor && (
              <span
                className="ui-select-dot"
                style={{ background: opt.dotColor }}
                aria-hidden="true"
              />
            )}
            <SelectItemText className="ui-select-item-label">{opt.label}</SelectItemText>
          </span>
          <span className="ui-select-item-right">
            {opt.meta && <span className="ui-select-item-meta">{opt.meta}</span>}
            <SelectItemIndicator className="ui-select-check">
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="20 6 9 17 4 12" />
              </svg>
            </SelectItemIndicator>
          </span>
        </SelectItem>
      </React.Fragment>
    ));

  return (
    <Select<string>
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) setSearchQuery("");
      }}
      query={searchable ? searchQuery : undefined}
      onQueryChange={searchable ? (nextQuery) => setSearchQuery(nextQuery) : undefined}
      value={encodeVal(value)}
      disabled={disabled}
      filter={
        searchable
          ? (item, rawQuery) => {
              const q = rawQuery.trim().toLowerCase();
              if (!q) return true;
              if ((item.label || "").toLowerCase().includes(q)) return true;
              const kws = keywordsMap.get(String(item.value));
              return Boolean(kws && kws.some((kw) => kw.toLowerCase().includes(q)));
            }
          : undefined
      }
      onValueChange={(next) => {
        if (next != null) {
          onChange(decodeVal(next));
        }
        setOpen(false);
        setSearchQuery("");
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={(state) =>
          [
            "ui-select-trigger",
            "glui-tactile",
            size === "sm" ? "ui-select-sm" : "",
            active ? "is-active" : "",
            fullWidth ? "is-full" : "",
            state.open ? "is-open" : "",
            className,
          ]
            .filter(Boolean)
            .join(" ")
        }
      >
        <span className="ui-select-trigger-inner">
          {selectedOpt?.dotColor && (
            <span
              className="ui-select-dot"
              style={{ background: selectedOpt.dotColor }}
              aria-hidden="true"
            />
          )}
          <SelectValue className="ui-select-value" placeholder={placeholder}>
            {selectedOpt ? selectedOpt.label : placeholder || value}
          </SelectValue>
        </span>
        <svg
          className="ui-select-chevron"
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </SelectTrigger>

      <SelectContent
        ref={contentRef}
        side="bottom"
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className={
          searchable
            ? "ui-select-content glui-motion-popover is-searchable"
            : "ui-select-content glui-motion-popover"
        }
      >
        {searchable ? (
          <>
            <div className="ui-select-search-wrap">
              <svg
                className="ui-select-search-icon"
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <circle cx="11" cy="11" r="7.5" />
                <line x1="20.5" y1="20.5" x2="16.4" y2="16.4" />
              </svg>
              <SelectInput
                className="ui-select-search-input"
                aria-label={searchPlaceholder || ariaLabel || "Filter options"}
                placeholder={searchPlaceholder || "Cari…"}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                    setSearchQuery("");
                  }
                }}
              />
            </div>
            <SelectList className="ui-select-list">{renderItems()}</SelectList>
            <SelectEmpty className="ui-select-empty">{emptyText || "Tidak ada hasil."}</SelectEmpty>
          </>
        ) : (
          renderItems()
        )}
      </SelectContent>
    </Select>
  );
}
