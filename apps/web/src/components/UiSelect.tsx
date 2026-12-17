import React, { useMemo } from "react";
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
  const selectedOpt = options.find((o) => o.value === value);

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
    options.map((opt) => (
      <React.Fragment key={opt.value || EMPTY_SENTINEL}>
        {opt.separatorBefore && <SelectSeparator className="ui-select-sep" />}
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
            <SelectItemText className="ui-select-item-label">
              {opt.label}
            </SelectItemText>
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
      }}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={(state) =>
          [
            "ui-select-trigger",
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
        side="bottom"
        align="start"
        sideOffset={6}
        collisionPadding={12}
        className={searchable ? "ui-select-content is-searchable" : "ui-select-content"}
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
              />
            </div>
            <SelectList className="ui-select-list">{renderItems()}</SelectList>
            <SelectEmpty className="ui-select-empty">
              {emptyText || "Tidak ada hasil."}
            </SelectEmpty>
          </>
        ) : (
          renderItems()
        )}
      </SelectContent>
    </Select>
  );
}
