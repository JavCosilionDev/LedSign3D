// @vitest-environment jsdom
import { describe, it, expect, vi } from "vitest";
import { downloadBlob, slugify } from "./download";

describe("slugify", () => {
  it("elimina la extensión y normaliza el nombre", () => {
    expect(slugify("Corazón.svg")).toBe("corazon");
    expect(slugify("Mi Letrero LED.svg")).toBe("mi-letrero-led");
  });

  it("devuelve un valor seguro si el nombre es vacío o solo extensión", () => {
    expect(slugify(".svg")).toBe("ledsign3d");
    expect(slugify("")).toBe("ledsign3d");
  });
});

describe("downloadBlob", () => {
  it("revoca el object URL después de que el navegador inicie la descarga", () => {
    vi.useFakeTimers();
    const url = "blob:ledsign3d";
    const originalCreate = URL.createObjectURL;
    const originalRevoke = URL.revokeObjectURL;
    const createObjectURL = vi.fn(() => url);
    const revokeObjectURL = vi.fn();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);

    try {
      downloadBlob(new Blob(["modelo"]), "modelo.zip");

      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(click).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).not.toHaveBeenCalled();
      expect(document.querySelector("a")).toBeNull();

      vi.runAllTimers();

      expect(revokeObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith(url);
    } finally {
      URL.createObjectURL = originalCreate;
      URL.revokeObjectURL = originalRevoke;
      vi.useRealTimers();
    }
  });
});
