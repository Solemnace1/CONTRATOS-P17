import { analizar, evaluarRegla } from "@/demo/analizador";
import { analisis } from "@/lib/analisis";
import { cambiarIdioma } from "@/lib/idioma";
import arrendamiento from "../../../backend/ejemplos/arrendamiento.txt?raw";
import laboral from "../../../backend/ejemplos/laboral.txt?raw";
import servicios from "../../../backend/ejemplos/servicios.txt?raw";

describe("traducción del análisis", () => {
  afterEach(() => cambiarIdioma("es"));

  it("cada explicación, resumen y evidencia de los ejemplos tiene versión en inglés", () => {
    cambiarIdioma("en");
    const reglas = [
      { tipo: "requiere_clausula", clausula: "terminacion" },
      { tipo: "max_penalizacion_pct", valor: 20 },
      { tipo: "aviso_minimo_dias", valor: 30 },
      { tipo: "prohibe_clausula", clausula: "no_competencia" },
      { tipo: "requiere_texto", patron: "tribunales .{0,40}chihuahua" },
    ] as const;
    for (const [texto, tipo] of [[arrendamiento, "arrendamiento"], [servicios, "servicios"], [laboral, "laboral"]] as const) {
      const { clausulas } = analizar(texto, tipo);
      for (const c of clausulas) if (c.explicacion) expect(analisis(c.explicacion), c.explicacion).not.toBe(c.explicacion);
      const vistas = clausulas.map((c) => ({ numero: c.numero, tipo: c.tipo, texto: c.texto, titulo: c.titulo }));
      for (const r of reglas) {
        const ev = evaluarRegla(r, vistas, tipo).evidencia;
        expect(analisis(ev), ev).not.toBe(ev);
      }
    }
  });

  it("en español deja el texto igual", () => {
    expect(analisis("Vigencia de 12 meses.")).toBe("Vigencia de 12 meses.");
  });
});
