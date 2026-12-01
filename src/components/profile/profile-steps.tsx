"use client";

import { ChoiceChips } from "@/components/ui/choice-chips";
import { ColorSwatches } from "@/components/ui/color-swatches";
import { NumberField, TextField } from "@/components/ui/field";
import {
  BODY_SHAPE_INFO,
  BODY_SHAPES,
  BUILD_LABELS,
  BUILDS,
  CLOTHING_LINE_LABELS,
  CLOTHING_LINES,
  FIT_PREFERENCE_LABELS,
  FIT_PREFERENCES,
  LETTER_SIZES,
  SKIN_TONE_INFO,
  SKIN_TONES,
  STYLE_LABELS,
  STYLES,
  UNDERTONE_INFO,
  UNDERTONES,
  type BodyShape,
  type ClothingLine,
} from "@/lib/schemas/enums";
import { computeAge, type ProfileDraft } from "@/lib/schemas/profile";

export type StepProps = {
  draft: ProfileDraft;
  update: (patch: ProfileDraft) => void;
  errors: Record<string, string>;
};

const SHAPES_BY_LINE: Record<ClothingLine, ReadonlyArray<BodyShape>> = {
  hombre: ["rectangulo", "triangulo", "triangulo_invertido", "ovalo", "trapecio"],
  mujer: ["reloj_de_arena", "pera", "manzana", "rectangulo", "triangulo_invertido"],
  ambas: BODY_SHAPES,
};

function options<T extends string>(keys: ReadonlyArray<T>, labels: Readonly<Record<T, string>>) {
  return keys.map((value) => ({ value, label: labels[value] }));
}

export function BasicsStep({ draft, update, errors }: StepProps) {
  const age = draft.birthYear ? computeAge(draft.birthYear) : null;
  return (
    <div className="grid gap-6">
      <TextField
        label="¿Cómo te llamamos?"
        value={draft.displayName}
        onChange={(displayName) => update({ displayName })}
        error={errors.displayName}
        maxLength={60}
      />
      <NumberField
        label="Año de nacimiento"
        value={draft.birthYear}
        onChange={(birthYear) => update({ birthYear })}
        error={errors.birthYear}
        placeholder="1995"
        hint={age !== null && age > 0 && age < 120 ? `Tienes unos ${age} años.` : "Para ajustar el estilo a tu edad."}
      />
      <ChoiceChips
        legend="¿De qué sección compras tu ropa?"
        options={options(CLOTHING_LINES, CLOTHING_LINE_LABELS)}
        value={draft.clothingLine}
        onChange={(clothingLine) => update({ clothingLine })}
        error={errors.clothingLine}
        hint="Así las sugerencias de SHEIN salen de la sección correcta."
      />
    </div>
  );
}

export function BodyStep({ draft, update, errors }: StepProps) {
  const shapes = SHAPES_BY_LINE[draft.clothingLine ?? "ambas"];
  const measurements = draft.measurementsCm ?? {};
  const setMeasurement = (key: keyof typeof measurements, value: number | undefined) =>
    update({ measurementsCm: { ...measurements, [key]: value } });

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="Estatura"
          unit="cm"
          value={draft.heightCm}
          onChange={(heightCm) => update({ heightCm })}
          error={errors.heightCm}
          placeholder="172"
        />
        <NumberField
          label="Peso"
          unit="kg"
          step={0.1}
          value={draft.weightKg}
          onChange={(weightKg) => update({ weightKg })}
          error={errors.weightKg}
          placeholder="70"
        />
      </div>
      <ChoiceChips
        legend="Complexión"
        options={options(BUILDS, BUILD_LABELS)}
        value={draft.build}
        onChange={(build) => update({ build })}
        error={errors.build}
      />
      <ChoiceChips
        legend="Forma del cuerpo"
        optional
        allowClear
        columns={2}
        options={shapes.map((value) => ({ value, ...BODY_SHAPE_INFO[value] }))}
        value={draft.bodyShape}
        onChange={(bodyShape) => update({ bodyShape })}
        hint="Si no sabes, déjalo vacío: la IA lo deduce de tus medidas."
      />
      <details className="border border-line p-4 open:pb-5">
        <summary className="cursor-pointer text-sm font-semibold">
          Medidas con cinta métrica <span className="font-normal text-muted">(opcional, mejora la talla sugerida)</span>
        </summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <NumberField label="Pecho / busto" unit="cm" optional value={measurements.chest} onChange={(value) => setMeasurement("chest", value)} error={errors["measurementsCm.chest"]} />
          <NumberField label="Cintura" unit="cm" optional value={measurements.waist} onChange={(value) => setMeasurement("waist", value)} error={errors["measurementsCm.waist"]} />
          <NumberField label="Cadera" unit="cm" optional value={measurements.hips} onChange={(value) => setMeasurement("hips", value)} error={errors["measurementsCm.hips"]} />
          <NumberField label="Hombros" unit="cm" optional value={measurements.shoulders} onChange={(value) => setMeasurement("shoulders", value)} error={errors["measurementsCm.shoulders"]} />
          <NumberField label="Entrepierna" unit="cm" optional value={measurements.inseam} onChange={(value) => setMeasurement("inseam", value)} error={errors["measurementsCm.inseam"]} />
        </div>
      </details>
    </div>
  );
}

export function ColoringStep({ draft, update, errors }: StepProps) {
  return (
    <div className="grid gap-6">
      <ChoiceChips
        legend="Tono de piel"
        options={SKIN_TONES.map((value) => ({ value, label: SKIN_TONE_INFO[value].label, swatch: SKIN_TONE_INFO[value].hex }))}
        value={draft.skinTone}
        onChange={(skinTone) => update({ skinTone })}
        error={errors.skinTone}
        hint="Sirve para elegir colores que te favorezcan."
      />
      <ChoiceChips
        legend="Subtono"
        optional
        allowClear
        columns={3}
        options={UNDERTONES.map((value) => ({ value, ...UNDERTONE_INFO[value] }))}
        value={draft.undertone}
        onChange={(undertone) => update({ undertone })}
        hint="Truco: mira las venas de tu muñeca con luz natural."
      />
    </div>
  );
}

export function SizesStep({ draft, update, errors }: StepProps) {
  const sizes = draft.sizes ?? {};
  const letterOptions = LETTER_SIZES.map((value) => ({ value, label: value }));
  return (
    <div className="grid gap-6">
      <ChoiceChips
        legend="Talla de playeras y camisas"
        options={letterOptions}
        value={sizes.top}
        onChange={(top) => update({ sizes: { ...sizes, top } })}
        error={errors["sizes.top"] ?? errors.sizes}
      />
      <ChoiceChips
        legend="Talla de pantalón (letra)"
        optional
        allowClear
        options={letterOptions}
        value={sizes.bottom}
        onChange={(bottom) => update({ sizes: { ...sizes, bottom } })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <NumberField
          label="Talla de pantalón (cintura)"
          unit="in"
          optional
          value={sizes.waistIn}
          onChange={(waistIn) => update({ sizes: { ...sizes, waistIn } })}
          error={errors["sizes.waistIn"]}
          placeholder="32"
        />
        <NumberField
          label="Calzado"
          unit="MX"
          optional
          step={0.5}
          value={sizes.shoeMx}
          onChange={(shoeMx) => update({ sizes: { ...sizes, shoeMx } })}
          error={errors["sizes.shoeMx"]}
          placeholder="27"
        />
      </div>
    </div>
  );
}

export function TasteStep({ draft, update, errors }: StepProps) {
  return (
    <div className="grid gap-7">
      <ChoiceChips
        legend="Estilos que te gustan"
        multiple
        options={options(STYLES, STYLE_LABELS)}
        value={draft.styles}
        onChange={(styles) => update({ styles })}
        error={errors.styles}
      />
      <ColorSwatches
        legend="Colores favoritos"
        value={draft.favoriteColors}
        onChange={(favoriteColors) => update({ favoriteColors })}
        disabled={draft.avoidColors}
      />
      <ColorSwatches
        legend="Colores que prefieres evitar"
        value={draft.avoidColors}
        onChange={(avoidColors) => update({ avoidColors })}
        disabled={draft.favoriteColors}
      />
      <ChoiceChips
        legend="¿Cómo te gusta que te quede la ropa?"
        options={options(FIT_PREFERENCES, FIT_PREFERENCE_LABELS)}
        value={draft.fitPreference}
        onChange={(fitPreference) => update({ fitPreference })}
        error={errors.fitPreference}
      />
      <NumberField
        label="Presupuesto máximo por prenda"
        unit="MXN"
        optional
        value={draft.budgetMXN}
        onChange={(budgetMXN) => update({ budgetMXN })}
        error={errors.budgetMXN}
        placeholder="400"
        hint="Lo usamos para las sugerencias de compra en SHEIN."
      />
      <TextField
        label="Algo más que debamos saber"
        optional
        multiline
        maxLength={500}
        value={draft.notes}
        onChange={(notes) => update({ notes })}
        placeholder="Ej. no uso cuello de tortuga, me gustan los colores tierra…"
      />
    </div>
  );
}
