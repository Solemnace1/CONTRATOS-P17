import { act, render, screen } from "@testing-library/react";
import { EN } from "@/lib/en";
import { cambiarIdioma, SelectorIdioma, t } from "@/lib/idioma";

describe("idioma", () => {
  afterEach(() => cambiarIdioma("es"));

  it("traduce con variables y deja el español si falta la traducción", () => {
    cambiarIdioma("en");
    expect(t("Tienes {n} contratos por revisar", { n: 3 })).toBe("You have 3 contracts to review");
    expect(t("Texto sin traducción")).toBe("Texto sin traducción");
    cambiarIdioma("es");
    expect(t("Tienes {n} contratos por revisar", { n: 3 })).toBe("Tienes 3 contratos por revisar");
  });

  it("cada variable del español existe en la traducción", () => {
    for (const [es, en] of Object.entries(EN)) {
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join();
      expect(vars(en), es).toBe(vars(es));
    }
  });

  it("el selector cambia el idioma y lo recuerda", () => {
    render(<SelectorIdioma />);
    act(() => screen.getByRole("button", { name: "English" }).click());
    expect(t("Reglas")).toBe("Rules");
    expect(localStorage.getItem("contratos-idioma")).toBe("en");
    expect(document.documentElement.lang).toBe("en");
  });
});
