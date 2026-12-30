"use client";

import { X } from "lucide-react";
import { ChoiceChips } from "@/components/ui/choice-chips";
import { cn } from "@/components/ui/cn";
import { ColorSwatches } from "@/components/ui/color-swatches";
import { Field, INPUT, NumberField, SelectField, TextField } from "@/components/ui/field";
import { bannedForOccasion } from "@/lib/cabina/outfit-rules";
import { CONDITION_DEFAULT_SCORE, CONDITION_SCORES, describeConditionScore } from "@/lib/schemas/condition";
import {
  COLOR_FAMILIES,
  FORMALITIES,
  FORMALITY_LABELS,
  GARMENT_CATEGORIES,
  GARMENT_CATEGORY_LABELS,
  GARMENT_CONDITION_INFO,
  GARMENT_CONDITIONS,
  GARMENT_TYPE_KEYS,
  GARMENT_TYPE_NAMES,
  GARMENT_TYPES,
  LETTER_SIZES,
  OCCASION_LABELS,
  OCCASIONS,
  SEASON_LABELS,
  SEASONS,
  STYLE_LABELS,
  STYLES,
  type GarmentType,
} from "@/lib/schemas/enums";
import {
  GARMENT_FIT_LABELS,
  GARMENT_FITS,
  MAX_COLOR_FAMILIES,
  MAX_STYLES,
  PATTERN_LABELS,
  PATTERNS,
  PRINT_PLACEMENT_LABELS,
  PRINT_PLACEMENTS,
  type GarmentFormValues,
} from "@/lib/schemas/garment";

export type GarmentFormErrors = Record<string, string>;

/** Errores de zod → { campo: mensaje } (el primero de cada campo). */
export function toFieldErrors(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): GarmentFormErrors {
  const errors: GarmentFormErrors = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? "");
    errors[key] ??= issue.message;
  }
  return errors;
}

function options<T extends string>(values: ReadonlyArray<T>, labels: Readonly<Record<T, string>>) {
  return values.map((value) => ({ value, label: labels[value] }));
}

type Props = {
  values: GarmentFormValues;
  onChange: (patch: Partial<GarmentFormValues>) => void;
  errors: GarmentFormErrors;
};

/** Ficha editable de una prenda (alta y edición). */
export function GarmentForm({ values, onChange, errors }: Props) {
  const colorsFull = values.colorFamilies.length >= MAX_COLOR_FAMILIES;
  const type = values.type;
  // Las ocasiones a las que su tipo nunca va (unos pants al trabajo) no se ofrecen: La Cabina no la usaría ahí.
  const bannedOccasions = type ? OCCASIONS.filter((occasion) => bannedForOccasion({ type }, occasion)) : [];
  const occasionHint = [
    "La IA las sugiere al ver las fotos. Cuentan al calificar un outfit para cada ocasión.",
    type && bannedOccasions.length
      ? `${GARMENT_TYPE_NAMES[type]}: no va para ${bannedOccasions.map((occasion) => OCCASION_LABELS[occasion].toLowerCase()).join(", ")}.`
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className="flex flex-col gap-6">
      <TextField
        label="Nombre"
        value={values.name}
        onChange={(name) => onChange({ name })}
        error={errors.name}
        maxLength={60}
        placeholder="Sudadera negra con capucha"
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Tipo" error={errors.type}>
          {({ id, describedBy, invalid }) => (
            <select
              id={id}
              aria-describedby={describedBy}
              aria-invalid={invalid}
              value={values.type ?? ""}
              onChange={(event) => {
                const next = (event.target.value || undefined) as GarmentType | undefined;
                // Al cambiar el tipo se quitan las ocasiones a las que el nuevo tipo no puede ir.
                onChange({ type: next, occasions: next ? values.occasions.filter((occasion) => !bannedForOccasion({ type: next }, occasion)) : values.occasions });
              }}
              className={INPUT}
            >
              <option value="">Elige…</option>
              {GARMENT_CATEGORIES.map((category) => (
                <optgroup key={category} label={GARMENT_CATEGORY_LABELS[category]}>
                  {GARMENT_TYPE_KEYS.filter((type) => GARMENT_TYPES[type] === category).map((type) => (
                    <option key={type} value={type}>
                      {GARMENT_TYPE_NAMES[type]}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
        </Field>
        <SelectField
          label="Estampado"
          value={values.pattern}
          options={options(PATTERNS, PATTERN_LABELS)}
          onChange={(pattern = "liso") =>
            // Una prenda lisa no tiene dónde llevar estampado.
            onChange(pattern === "liso" ? { pattern, printPlacement: "ninguno" } : { pattern })
          }
        />
      </div>

      {values.pattern !== "liso" && (
        <SelectField
          label="¿Dónde va el estampado o logo?"
          value={values.printPlacement}
          options={options(PRINT_PLACEMENTS, PRINT_PLACEMENT_LABELS)}
          onChange={(printPlacement) => onChange({ printPlacement: printPlacement ?? "ninguno" })}
          hint="Ayuda al probador a ponerlo en su lugar."
        />
      )}

      <ChoiceChips
        legend="Formalidad"
        options={options(FORMALITIES, FORMALITY_LABELS)}
        value={values.formality}
        onChange={(formality) => onChange({ formality })}
        error={errors.formality}
      />

      <ChoiceChips
        multiple
        optional
        legend="Ocasiones"
        hint={occasionHint}
        options={options(
          OCCASIONS.filter((occasion) => !bannedOccasions.includes(occasion)),
          OCCASION_LABELS,
        )}
        value={values.occasions}
        onChange={(occasions) => onChange({ occasions })}
      />

      <ChoiceChips
        multiple
        legend="Temporada"
        hint="Si no marcas ninguna, cuenta como de todo el año."
        options={options(SEASONS, SEASON_LABELS)}
        value={values.seasons}
        onChange={(seasons) => onChange({ seasons })}
      />

      <ChoiceChips
        legend="Estado"
        optional
        columns={3}
        hint="Lo marcas tú: la IA no puede saber desde la foto qué tan usada está."
        options={GARMENT_CONDITIONS.map((value) => ({ value, label: GARMENT_CONDITION_INFO[value].label, hint: GARMENT_CONDITION_INFO[value].hint }))}
        value={values.condition}
        onChange={(condition) => onChange({ condition })}
        allowClear
      />

      <ConditionScorePicker value={values.conditionScore} onChange={(conditionScore) => onChange({ conditionScore })} error={errors.conditionScore} />

      <div className="flex flex-col gap-3">
        <ColorSwatches
          legend="Colores"
          value={values.colorFamilies}
          onChange={(colorFamilies) => onChange({ colorFamilies })}
          hint={`Máximo ${MAX_COLOR_FAMILIES}. Son los que usan los filtros de la tienda.`}
          disabled={colorsFull ? COLOR_FAMILIES.filter((color) => !values.colorFamilies.includes(color)) : []}
        />
        {errors.colorFamilies && <p className="text-xs text-danger">{errors.colorFamilies}</p>}
        {values.colors.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">Tonos detectados:</span>
            {values.colors.map((color, index) => (
              <span key={`${color.hex}-${index}`} className="inline-flex items-center gap-1.5 border border-line py-1 pl-2 pr-1 text-xs">
                <span aria-hidden className="size-3 rounded-full border border-black/10" style={{ background: color.hex }} />
                {color.name}
                <button
                  type="button"
                  aria-label={`Quitar ${color.name}`}
                  onClick={() => onChange({ colors: values.colors.filter((_, position) => position !== index) })}
                  className="p-0.5 hover:bg-surface"
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Talla" optional error={errors.size}>
          {({ id, describedBy, invalid }) => (
            <>
              <input
                id={id}
                list={`${id}-tallas`}
                value={values.size}
                maxLength={12}
                autoComplete="off"
                placeholder="M, 32, 27 MX…"
                aria-describedby={describedBy}
                aria-invalid={invalid}
                onChange={(event) => onChange({ size: event.target.value })}
                className={INPUT}
              />
              <datalist id={`${id}-tallas`}>
                {LETTER_SIZES.map((size) => (
                  <option key={size} value={size} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <TextField label="Marca" optional value={values.brand} onChange={(brand) => onChange({ brand })} error={errors.brand} maxLength={40} />
        <NumberField
          label="Precio"
          optional
          unit="MXN"
          value={values.priceMXN}
          onChange={(priceMXN) => onChange({ priceMXN })}
          error={errors.priceMXN}
          hint="Para calcular el costo por uso"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Corte"
          optional
          value={values.fit}
          options={options(GARMENT_FITS, GARMENT_FIT_LABELS)}
          onChange={(fit) => onChange({ fit })}
        />
        <TextField
          label="Material"
          optional
          value={values.material}
          onChange={(material) => onChange({ material })}
          error={errors.material}
          maxLength={40}
          placeholder="Algodón, mezclilla…"
        />
      </div>

      <ChoiceChips
        multiple
        optional
        legend="Estilo"
        hint={`Máximo ${MAX_STYLES}.`}
        options={options(STYLES, STYLE_LABELS)}
        value={values.styles}
        onChange={(styles) => {
          if (styles.length <= MAX_STYLES) onChange({ styles });
        }}
        error={errors.styles}
      />

      <TextField
        multiline
        optional
        label="Descripción"
        value={values.description}
        onChange={(description) => onChange({ description })}
        error={errors.description}
        maxLength={280}
      />
    </div>
  );
}

/**
 * Calificación del estado del 1 al 10 (opcional): afina el estado general y, si la pones, es la que cuenta para las
 * calificaciones y la depuración. Toca el número elegido otra vez para quitarla.
 */
function ConditionScorePicker({
  value,
  onChange,
  error,
}: {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  error?: string;
}) {
  const defaults = Object.entries(CONDITION_DEFAULT_SCORE)
    .map(([condition, score]) => `${GARMENT_CONDITION_INFO[condition as keyof typeof CONDITION_DEFAULT_SCORE].label.toLowerCase()} = ${score}`)
    .join(", ");
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-semibold">
        Calificación del estado<span className="ml-1 font-normal text-muted">(opcional, del 1 al 10)</span>
      </legend>
      <div role="radiogroup" aria-label="Calificación del estado, del 1 al 10" className="grid grid-cols-10 gap-1">
        {CONDITION_SCORES.map((score) => {
          const active = value === score;
          return (
            <button
              key={score}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${score}: ${describeConditionScore(score)}`}
              title={describeConditionScore(score)}
              onClick={() => onChange(active ? undefined : score)}
              className={cn(
                "h-9 border text-sm font-semibold tabular-nums transition-colors",
                active ? "border-ink bg-ink text-paper" : "border-line bg-paper hover:border-ink",
                !active && score <= 4 && "text-danger",
              )}
            >
              {score}
            </button>
          );
        })}
      </div>
      <p className={cn("text-xs", error ? "text-danger" : "text-muted")}>
        {error ??
          (value != null
            ? `${value}/10: ${describeConditionScore(value).toLowerCase()}. Esta calificación manda sobre el estado de arriba. Tócala otra vez para quitarla.`
            : `Para afinar el estado: 1 muy gastada, 10 impecable. Sin calificación cuenta el estado de arriba (${defaults}). 4 o menos cuenta como gastada.`)}
      </p>
    </fieldset>
  );
}
