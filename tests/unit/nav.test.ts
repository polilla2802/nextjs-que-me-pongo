import { describe, expect, it } from "vitest";
import { activeSection, isCategoryActive } from "@/lib/store/nav";

describe("activeSection", () => {
  it("marca la sección en su página y en sus subpáginas", () => {
    expect(activeSection("/outfits")).toBe("outfits");
    expect(activeSection("/outfits/abc123")).toBe("outfits");
    expect(activeSection("/closet/nueva")).toBe("closet");
    expect(activeSection("/perfil")).toBe("perfil");
    expect(activeSection("/depurar")).toBe("depurar");
  });

  it("no confunde rutas que solo empiezan igual ni marca páginas que no son sección", () => {
    expect(activeSection("/closets")).toBeNull();
    expect(activeSection("/probador")).toBeNull();
    expect(activeSection("/")).toBeNull();
  });
});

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
