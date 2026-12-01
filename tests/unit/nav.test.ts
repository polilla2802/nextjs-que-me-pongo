import { describe, expect, it } from "vitest";
import { isCategoryActive } from "@/lib/store/nav";

describe("isCategoryActive", () => {
  it("'Todo' solo está activo sin filtros", () => {
    expect(isCategoryActive("/closet", "/closet", "")).toBe(true);
    expect(isCategoryActive("/closet", "/closet", "tipo=camisa")).toBe(false);
  });

  it("coincide cuando los filtros son los mismos", () => {
    expect(isCategoryActive("/closet?tipo=camisa", "/closet", "tipo=camisa")).toBe(true);
    expect(isCategoryActive("/closet?tipo=camisa", "/closet", "tipo=playera")).toBe(false);
  });

  it("ignora la búsqueda de texto", () => {
    expect(isCategoryActive("/closet?tipo=camisa", "/closet", "tipo=camisa&q=vino")).toBe(true);
  });

  it("no coincide en otra ruta", () => {
    expect(isCategoryActive("/closet", "/cabina", "")).toBe(false);
  });
});
