"use client";

import { useId, type ReactNode } from "react";
import { cn } from "./cn";

/** Estilo de los campos de texto; sirve para inputs propios dentro de <Field>. */
export const INPUT =
  "h-11 w-full border border-line bg-paper px-3 text-sm text-ink placeholder:text-muted/70 focus:border-ink focus:outline-none aria-[invalid=true]:border-danger";

type FieldProps = {
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  children: (props: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
};

export function Field({ label, hint, error, optional, children }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const describedBy = error || hint ? hintId : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
        {optional && <span className="ml-1 font-normal text-muted">(opcional)</span>}
      </label>
      {children({ id, describedBy, invalid: Boolean(error) })}
      {(error || hint) && (
        <p id={hintId} className={cn("text-xs", error ? "text-danger" : "text-muted")}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

type TextFieldProps = {
  label: string;
  value: string | undefined;
  onChange: (value: string) => void;
  hint?: string;
  error?: string;
  optional?: boolean;
  placeholder?: string;
  maxLength?: number;
  multiline?: boolean;
};

export function TextField({ label, value, onChange, hint, error, optional, placeholder, maxLength, multiline }: TextFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) =>
        multiline ? (
          <textarea
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            value={value ?? ""}
            placeholder={placeholder}
            maxLength={maxLength}
            rows={3}
            onChange={(event) => onChange(event.target.value)}
            className={cn(INPUT, "h-auto py-2")}
          />
        ) : (
          <input
            id={id}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            value={value ?? ""}
            placeholder={placeholder}
            maxLength={maxLength}
            onChange={(event) => onChange(event.target.value)}
            className={INPUT}
          />
        )
      }
    </Field>
  );
}

type NumberFieldProps = {
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  unit?: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  placeholder?: string;
  step?: number;
};

export function NumberField({ label, value, onChange, unit, hint, error, optional, placeholder, step = 1 }: NumberFieldProps) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <div className="relative">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            step={step}
            aria-describedby={describedBy}
            aria-invalid={invalid}
            value={value ?? ""}
            placeholder={placeholder}
            onChange={(event) => {
              const next = event.target.valueAsNumber;
              onChange(Number.isFinite(next) ? next : undefined);
            }}
            className={cn(INPUT, unit && "pr-12")}
          />
          {unit && (
            <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-muted">
              {unit}
            </span>
          )}
        </div>
      )}
    </Field>
  );
}

type SelectFieldProps<T extends string> = {
  label: string;
  value: T | undefined;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T | undefined) => void;
  hint?: string;
  error?: string;
  optional?: boolean;
  placeholder?: string;
};

export function SelectField<T extends string>({ label, value, options, onChange, hint, error, optional, placeholder = "Elige…" }: SelectFieldProps<T>) {
  return (
    <Field label={label} hint={hint} error={error} optional={optional}>
      {({ id, describedBy, invalid }) => (
        <select
          id={id}
          aria-describedby={describedBy}
          aria-invalid={invalid}
          value={value ?? ""}
          onChange={(event) => onChange((event.target.value || undefined) as T | undefined)}
          className={INPUT}
        >
          <option value="">{placeholder}</option>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}
