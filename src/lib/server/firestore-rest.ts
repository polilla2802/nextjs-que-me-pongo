/**
 * La API REST de Firestore devuelve cada valor con su tipo ({ stringValue: "…" }, { mapValue: { fields } }, …).
 * Esto lo convierte en JSON simple. Las fechas quedan como texto ISO y los enteros como número.
 */
export function decodeFirestoreValue(value: unknown): unknown {
  if (!value || typeof value !== "object") return null;
  const typed = value as Record<string, unknown>;
  if ("stringValue" in typed) return typed.stringValue;
  if ("booleanValue" in typed) return typed.booleanValue;
  if ("integerValue" in typed) return Number(typed.integerValue);
  if ("doubleValue" in typed) return Number(typed.doubleValue);
  if ("timestampValue" in typed) return typed.timestampValue;
  if ("nullValue" in typed) return null;
  if ("mapValue" in typed) return decodeFirestoreFields((typed.mapValue as { fields?: unknown } | null)?.fields);
  if ("arrayValue" in typed) {
    const values = (typed.arrayValue as { values?: unknown } | null)?.values;
    return Array.isArray(values) ? values.map(decodeFirestoreValue) : [];
  }
  // referenceValue, geoPointValue, bytesValue: no se usan en los links.
  return null;
}

/** Los campos de un documento (o de un mapa) de la API REST, como objeto simple. */
export function decodeFirestoreFields(fields: unknown): Record<string, unknown> {
  if (!fields || typeof fields !== "object") return {};
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeFirestoreValue(value)]));
}
