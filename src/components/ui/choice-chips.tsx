"use client";

import { Check } from "lucide-react";
import { cn } from "./cn";

type Option<T extends string> = { value: T; label: string; hint?: string; swatch?: string };

type BaseProps<T extends string> = {
  legend: string;
  options: ReadonlyArray<Option<T>>;
  error?: string;
  hint?: string;
  optional?: boolean;
  columns?: 2 | 3 | 4;
};

type SingleProps<T extends string> = BaseProps<T> & {
  multiple?: false;
  value: T | undefined;
  onChange: (value: T | undefined) => void;
  /** Permite desmarcar la opción elegida (para campos opcionales). */
  allowClear?: boolean;
};

type MultiProps<T extends string> = BaseProps<T> & {
  multiple: true;
  value: T[] | undefined;
  onChange: (value: T[]) => void;
};

/** Chips de selección, como los filtros de la tienda. */
export function ChoiceChips<T extends string>(props: SingleProps<T> | MultiProps<T>) {
  const { legend, options, error, hint, optional, columns } = props;
  const selected = new Set<T>(props.multiple ? (props.value ?? []) : props.value ? [props.value] : []);

  function toggle(value: T) {
    if (props.multiple) {
      const next = new Set(selected);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      props.onChange(options.map((option) => option.value).filter((key) => next.has(key)));
    } else if (selected.has(value)) {
      if (props.allowClear) props.onChange(undefined);
    } else {
      props.onChange(value);
    }
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">
        {legend}
        {optional && <span className="ml-1 font-normal text-muted">(opcional)</span>}
      </legend>
      <div
        className={cn(
          "gap-2",
          columns ? `grid grid-cols-1 ${columns === 2 ? "sm:grid-cols-2" : columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-4"}` : "flex flex-wrap",
        )}
      >
        {options.map((option) => {
          const active = selected.has(option.value);
          return (
            <button
              key={option.value}
              type="button"
              role={props.multiple ? "checkbox" : "radio"}
              aria-checked={active}
              onClick={() => toggle(option.value)}
              className={cn(
                "flex items-center gap-2 border px-3 py-2 text-left text-sm transition-colors",
                active ? "border-ink bg-ink text-paper" : "border-line bg-paper hover:border-ink",
              )}
            >
              {option.swatch && (
                <span
                  aria-hidden
                  className="size-4 shrink-0 rounded-full border border-black/10"
                  style={{ background: option.swatch }}
                />
              )}
              <span className="flex flex-col">
                <span className="font-medium">{option.label}</span>
                {option.hint && (
                  <span className={cn("text-xs", active ? "text-paper/75" : "text-muted")}>{option.hint}</span>
                )}
              </span>
              {active && <Check aria-hidden className="ml-auto size-4 shrink-0" />}
            </button>
          );
        })}
      </div>
      {(error || hint) && <p className={cn("text-xs", error ? "text-danger" : "text-muted")}>{error ?? hint}</p>}
    </fieldset>
  );
}
