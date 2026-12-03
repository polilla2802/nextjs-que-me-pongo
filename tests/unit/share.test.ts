import { describe, expect, it } from "vitest";
import type { OutfitReview, SavedOutfit } from "@/lib/schemas/outfit";
import { garmentShareData, isOwnerPhotoUrl, outfitShareData, parseShare, shareChoices, shareCover, type PhotoCheck } from "@/lib/schemas/share";
import { isLocalOrigin, shareLinks, shareMessage, shareUrl } from "@/lib/share-links";
import { decodeFirestoreFields } from "@/lib/server/firestore-rest";
import { makeGarment } from "./fixtures";

const BUCKET = "que-me-pongo.firebasestorage.app";
const check: PhotoCheck = { bucket: BUCKET, allowEmulator: false };
const ID = "AbCdEfGhIjKlMnOpQrSt";

/** URL de descarga de Storage como las que guarda la app. */
function storageUrl(path: string, bucket = BUCKET): string {
  return `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(path)}?alt=media&token=abc`;
}

function photo(uid: string, name: string) {
  return {
    id: name,
    path: `users/${uid}/garments/g/${name}.jpg`,
    url: storageUrl(`users/${uid}/garments/g/${name}.jpg`),
    thumbPath: `users/${uid}/garments/g/${name}-thumb.jpg`,
    thumbUrl: storageUrl(`users/${uid}/garments/g/${name}-thumb.jpg`),
    width: 900,
    height: 1200,
    view: "frente" as const,
  };
}

const sweater = makeGarment({
  type: "sudadera",
  name: "Sudadera negra",
  priceMXN: 450,
  size: "M",
  condition: "usada",
  brand: "Zara",
  wornDates: ["2026-11-30"],
  photos: [photo("alice", "p1"), photo("alice", "p2")],
});

function outfit(overrides: Partial<SavedOutfit> = {}): SavedOutfit {
  return {
    id: "o1",
    title: "Urbano de verano",
    items: { top: sweater.id, bottom: "borrada", accessories: [] },
    source: "manual",
    favorite: false,
    wornDates: ["2026-12-01"],
    createdAt: null,
    itemsEditedAt: null,
    analysis: null,
    formality: "casual",
    season: "verano",
    occasion: null,
    explanation: "Te queda bien por tu complexión.",
    tips: [],
    ...overrides,
  };
}

/** Un análisis del estilista como el que se guarda con el outfit. */
const review: OutfitReview = {
  grade: 8.6,
  verdict: "Casual urbano bien resuelto",
  description: "Un look casual y relajado.",
  whyItWorks: ["La playera es la única prenda estampada.", "El pantalón holgado disimula la cadera."],
  features: ["Paleta neutra", "Estilo casual urbano"],
  occasions: ["cena", "diario", "viaje"],
  useCases: ["Cena informal con amigos"],
  improvements: ["Para una cena, cambia los tenis grises por los blancos."],
  rulesGrade: 10,
  rulesOk: true,
  broken: [],
  signature: "firma-de-prendas",
  formality: "casual",
  season: "verano",
  model: "claude-sonnet-5-5",
  estimatedUSD: 0.0143,
  analyzedAt: new Date("2026-12-02T18:00:00Z"),
};

describe("Compartir: lo que se guarda en el link", () => {
  it("una prenda lleva sus fotos y su ficha, sin precio, talla, estado ni usos", () => {
    const data = garmentShareData("alice", sweater);
    expect(data).toMatchObject({ ownerUid: "alice", kind: "garment", refId: sweater.id, title: "Sudadera negra", outfit: null });
    expect(data.garment?.photos).toHaveLength(2);
    expect(data.garment?.brand).toBe("Zara");
    const text = JSON.stringify(data);
    for (const hidden of ["priceMXN", "size", "condition", "wornDates", "450", "usada"]) expect(text).not.toContain(hidden);
  });

  it("un outfit lleva sus prendas que existen, sin comentarios; la foto del probador solo si se elige", () => {
    const byId = new Map([[sweater.id, sweater]]);
    const tryOn = { image: { path: "x", url: storageUrl("users/alice/tryons/t1.jpg"), thumbPath: "y", thumbUrl: storageUrl("users/alice/tryons/t1-thumb.jpg"), width: 1024, height: 1024 } };
    const plain = outfitShareData("alice", outfit(), byId);
    expect(plain.outfit?.pieces).toEqual([{ slot: "top", name: "Sudadera negra", type: "sudadera", photo: expect.objectContaining({ url: sweater.photos[0].url }) }]);
    expect(plain.outfit?.tryOn).toBeNull();
    expect(plain.outfit?.analysis).toBeNull();
    expect(JSON.stringify(plain)).not.toContain("complexión");
    expect(shareCover(plain)?.url).toBe(sweater.photos[0].url);

    const withPhoto = outfitShareData("alice", outfit(), byId, { tryOn });
    expect(shareCover(withPhoto)?.url).toBe(tryOn.image.url);
  });

  it("un outfit lleva el análisis del estilista como se ve, sin el modelo, el costo ni la firma; se puede ocultar", () => {
    const byId = new Map([[sweater.id, sweater]]);
    const data = outfitShareData("alice", outfit({ analysis: review }), byId, { review });
    expect(data.outfit?.analysis).toEqual({
      grade: 8.6,
      verdict: "Casual urbano bien resuelto",
      formality: "casual",
      season: "verano",
      rulesGrade: 10,
      rulesOk: true,
      broken: [],
      description: "Un look casual y relajado.",
      whyItWorks: review.whyItWorks,
      features: review.features,
      occasions: ["cena", "diario", "viaje"],
      useCases: review.useCases,
      improvements: review.improvements,
    });
    expect(data.outfit?.hideAnalysis).toBe(false);
    const text = JSON.stringify(data);
    for (const hidden of ["claude-sonnet", "0.0143", "firma-de-prendas", "analyzedAt", "complexión"]) expect(text).not.toContain(hidden);

    const hidden = outfitShareData("alice", outfit({ analysis: review }), byId, { review, hideAnalysis: true });
    expect(hidden.outfit).toMatchObject({ analysis: null, hideAnalysis: true });
  });

  it("al volver a abrir Compartir recuerda lo que se eligió; los links de antes comparten el análisis", () => {
    const byId = new Map([[sweater.id, sweater]]);
    const tryOn = { image: sweater.photos[0] };
    expect(shareChoices(outfitShareData("alice", outfit(), byId, { review }).outfit)).toEqual({ withTryOn: false, withAnalysis: true });
    expect(shareChoices(outfitShareData("alice", outfit(), byId, { tryOn, review, hideAnalysis: true }).outfit)).toEqual({ withTryOn: true, withAnalysis: false });
    // Un link de antes del análisis (sin hideAnalysis), o de una prenda.
    expect(shareChoices({ pieces: [], tryOn: null })).toEqual({ withTryOn: false, withAnalysis: true });
    expect(shareChoices(null)).toEqual({ withTryOn: false, withAnalysis: true });
  });
});

describe("Compartir: la página pública", () => {
  it("solo acepta fotos de nuestro bucket y de la carpeta de quien compartió", () => {
    expect(isOwnerPhotoUrl(storageUrl("users/alice/garments/g/p1.jpg"), "alice", check)).toBe(true);
    expect(isOwnerPhotoUrl(storageUrl("users/bob/garments/g/p1.jpg"), "alice", check)).toBe(false);
    expect(isOwnerPhotoUrl(storageUrl("users/alice/p1.jpg", "otro-bucket"), "alice", check)).toBe(false);
    expect(isOwnerPhotoUrl(storageUrl("users/alice/../bob/p1.jpg"), "alice", check)).toBe(false);
    expect(isOwnerPhotoUrl("https://evil.example/v0/b/x/o/users%2Falice%2Fp.jpg", "alice", check)).toBe(false);
    expect(isOwnerPhotoUrl("http://127.0.0.1:9199/v0/b/" + BUCKET + "/o/users%2Falice%2Fp.jpg", "alice", check)).toBe(false);
    expect(isOwnerPhotoUrl("http://127.0.0.1:9199/v0/b/" + BUCKET + "/o/users%2Falice%2Fp.jpg", "alice", { ...check, allowEmulator: true })).toBe(true);
    expect(isOwnerPhotoUrl("no es url", "alice", check)).toBe(false);
  });

  it("lee el documento de la API REST de Firestore", () => {
    const fields = {
      title: { stringValue: "Sudadera negra" },
      count: { integerValue: "3" },
      grade: { doubleValue: 8.6 },
      ok: { booleanValue: true },
      none: { nullValue: null },
      updatedAt: { timestampValue: "2026-12-02T18:00:00Z" },
      garment: { mapValue: { fields: { photos: { arrayValue: { values: [{ mapValue: { fields: { width: { integerValue: "900" } } } }] } } } } },
      empty: { arrayValue: {} },
    };
    expect(decodeFirestoreFields(fields)).toEqual({
      title: "Sudadera negra",
      count: 3,
      grade: 8.6,
      ok: true,
      none: null,
      updatedAt: "2026-12-02T18:00:00Z",
      garment: { photos: [{ width: 900 }] },
      empty: [],
    });
  });

  it("valida el link y descarta lo que no es del clóset de quien compartió", () => {
    const data = { ...garmentShareData("alice", sweater), updatedAt: "2026-12-02T18:00:00Z" };
    const share = parseShare(ID, data, check);
    expect(share?.kind).toBe("garment");
    expect(share?.updatedAt?.toISOString()).toBe("2026-12-02T18:00:00.000Z");

    // Una foto ajena se quita; si no queda ninguna, no hay nada que mostrar.
    const mixed = { ...data, garment: { ...data.garment!, photos: [data.garment!.photos[0], { ...data.garment!.photos[1], url: "https://evil.example/x.jpg" }] } };
    expect(parseShare(ID, mixed, check)?.garment?.photos).toHaveLength(1);
    const foreign = { ...data, ownerUid: "bob" };
    expect(parseShare(ID, foreign, check)).toBeNull();

    expect(parseShare("../users/alice", data, check)).toBeNull();
    expect(parseShare(ID, { ...data, kind: "otra" }, check)).toBeNull();
  });

  it("muestra el análisis del outfit validado, y nada si viene mal o se ocultó", () => {
    const byId = new Map([[sweater.id, sweater]]);
    const data = outfitShareData("alice", outfit({ analysis: review }), byId, { review });
    const shared = data.outfit!;
    const withAnalysis = (analysis: unknown, extra: object = {}) => ({ ...data, outfit: { ...shared, analysis, ...extra } });
    expect(parseShare(ID, data, check)?.outfit?.analysis).toEqual(shared.analysis);

    // Un link de antes del análisis se sigue viendo, sin él.
    const legacy = { formality: shared.formality, season: shared.season, occasion: shared.occasion, pieces: shared.pieces, tryOn: shared.tryOn };
    expect(parseShare(ID, { ...data, outfit: legacy }, check)?.outfit).toMatchObject({ analysis: null, hideAnalysis: false });

    // Sin una calificación válida no se muestra; las ocasiones desconocidas y lo que no es texto se quitan.
    expect(parseShare(ID, withAnalysis({ ...shared.analysis, grade: 42 }), check)?.outfit?.analysis).toBeNull();
    expect(parseShare(ID, withAnalysis({ ...shared.analysis, formality: "gala" }), check)?.outfit?.analysis).toBeNull();
    const messy = parseShare(ID, withAnalysis({ ...shared.analysis, occasions: ["cena", "boda"], improvements: ["Cambia los tenis.", 3, null, " "] }), check);
    expect(messy?.outfit?.analysis).toMatchObject({ occasions: ["cena"], improvements: ["Cambia los tenis."] });

    // Si se ocultó, no se muestra aunque el documento lo traiga.
    expect(parseShare(ID, withAnalysis(shared.analysis, { hideAnalysis: true }), check)?.outfit?.analysis).toBeNull();
  });
});

describe("Compartir: links a cada red", () => {
  const url = shareUrl(ID, "https://quemepongo.app/");
  const text = shareMessage("outfit", "Urbano de verano");

  it("arma el link público y el mensaje", () => {
    expect(url).toBe(`https://quemepongo.app/compartir/${ID}`);
    expect(text).toBe("Mira este outfit: Urbano de verano");
    expect(shareMessage("garment", "Sudadera")).toBe("Mira esta prenda de mi clóset: Sudadera");
  });

  it("codifica el mensaje y el link para cada red", () => {
    const links = shareLinks({ url, text, image: "https://img.example/a.jpg?x=1&y=2" });
    expect(links.whatsapp).toBe(`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`);
    expect(new URL(links.facebook).searchParams.get("u")).toBe(url);
    expect(new URL(links.x).searchParams.get("text")).toBe(text);
    expect(new URL(links.x).searchParams.get("url")).toBe(url);
    expect(new URL(links.telegram).searchParams.get("url")).toBe(url);
    expect(new URL(links.pinterest).searchParams.get("media")).toBe("https://img.example/a.jpg?x=1&y=2");
    expect(links.email.startsWith("mailto:?subject=")).toBe(true);
    expect(decodeURIComponent(links.email.split("body=")[1])).toBe(`${text}\n\n${url}`);
  });

  it("avisa cuando la app corre en tu compu", () => {
    expect(isLocalOrigin("http://localhost:3000")).toBe(true);
    expect(isLocalOrigin("http://192.168.1.20:3000")).toBe(true);
    expect(isLocalOrigin("https://quemepongo.app")).toBe(false);
  });
});
