// Paridad con el analizador de Python (backend/tests/test_analisis.py): mismos contratos,
// mismos resultados.
import arrendamiento from "../../../backend/ejemplos/arrendamiento.txt?raw";
import compraventa from "../../../backend/ejemplos/compraventa.txt?raw";
import confidencialidad from "../../../backend/ejemplos/confidencialidad.txt?raw";
import laboral from "../../../backend/ejemplos/laboral.txt?raw";
import servicios from "../../../backend/ejemplos/servicios.txt?raw";
import { analizar, evaluarRegla, evaluarRiesgo, clasificar, resumir, segmentar, similitud, vector } from "@/demo/analizador";

describe("analizador (paridad con Python)", () => {
  it.each([
    [arrendamiento, 11], [servicios, 11], [compraventa, 10], [laboral, 10], [confidencialidad, 9],
  ])("segmenta todas las cláusulas", (texto, n) => {
    const cs = segmentar(texto);
    expect(cs).toHaveLength(n);
    expect(cs[0].titulo).toBe("Objeto");
  });

  it("detecta los riesgos sembrados", () => {
    const { md, clausulas } = analizar(arrendamiento);
    expect(md.tipo).toBe("arrendamiento");
    expect(md.fechaFirma).toBe("2026-11-20");
    expect(md.mesesVigencia).toBe(12);
    expect(new Set(clausulas.filter((c) => c.riesgo === "alto").map((c) => c.titulo))).toEqual(new Set(["Renovación", "Intereses moratorios", "Pena convencional"]));
    const nc = analizar(laboral).clausulas.find((c) => c.tipo === "no_competencia")!;
    expect(nc.riesgo).toBe("alto");
    expect(nc.explicacion).toContain("art. 5 constitucional");
  });

  it.each([
    ["Se renovará automáticamente por periodos iguales con aviso de 60 días.", "medio"],
    ["Se renovará automáticamente por periodos iguales.", "alto"],
    ["Pagará una pena convencional del 5% del monto.", "medio"],
    ["Pagará una pena convencional del 25 por ciento del monto.", "alto"],
    ["Pagará intereses moratorios del 4% mensual.", "alto"],
    ["Deberá responder dentro de los 2 días siguientes.", "medio"],
    ["La confidencialidad será por tiempo indefinido.", "bajo"],
    ["El cliente pagará el precio en una sola exhibición.", "ninguno"],
  ])("riesgo de: %s", (texto, nivel) => {
    expect(evaluarRiesgo(clasificar("", texto), texto)[0]).toBe(nivel);
  });

  it("resume igual que Python", () => {
    expect(resumir("pago", "La renta mensual será de $12,000.00 pagadera dentro de los 5 días.")).toBe("Pago de $12,000.00 mensuales; vence a los 5 días.");
    expect(resumir("plazo", "Tendrá una vigencia de 24 (veinticuatro) meses.")).toBe("Vigencia de 24 meses.");
    expect(resumir("otra", "Las partes convienen en que el inmueble se use solo como oficina.")).toMatch(/^El inmueble/);
  });

  it("evalúa reglas del despacho", () => {
    const cs = analizar(arrendamiento).clausulas;
    expect(evaluarRegla({ tipo: "max_penalizacion_pct", valor: 20 }, cs, "arrendamiento").resultado).toBe("falla");
    expect(evaluarRegla({ tipo: "aviso_minimo_dias", valor: 30 }, cs, "arrendamiento").resultado).toBe("falla");
    expect(evaluarRegla({ tipo: "requiere_clausula", clausula: "terminacion" }, cs, "arrendamiento").resultado).toBe("cumple");
    expect(evaluarRegla({ tipo: "requiere_texto", patron: "tribunales .{0,40}chihuahua" }, cs, "arrendamiento").resultado).toBe("cumple");
    expect(evaluarRegla({ tipo: "prohibe_clausula", clausula: "no_competencia", contratos: ["laboral"] }, cs, "arrendamiento").resultado).toBe("no_aplica");
  });

  it("los vectores acercan frases parecidas", () => {
    const a = vector("renovación automática del contrato");
    expect(similitud(a, vector("el contrato se renovará automáticamente"))).toBeGreaterThan(similitud(a, vector("pago de la renta mensual")));
  });
});

describe("partes del contrato", () => {
  it("recupera acentos y ñ del texto original y elige la contraparte", async () => {
    const { metadatos, contraparte } = await import("@/demo/analizador");
    const texto = "CONTRATO que celebran por una parte DISTRIBUIDORA NORTEÑA DE ALIMENTOS, S.A. DE C.V., a quien se denominará LA CLIENTE, y por la otra DESARROLLOS DIGITALES CUMBRES, S.C., en lo sucesivo EL PRESTADOR.";
    const md = metadatos(texto);
    expect(md.partes[0]).toBe("DISTRIBUIDORA NORTEÑA DE ALIMENTOS");
    expect(contraparte(md.partes, "Distribuidora Norteña de Alimentos")).toBe("Desarrollos Digitales Cumbres");
    expect(contraparte(md.partes, "Otro cliente")).toBeNull();
  });
});
