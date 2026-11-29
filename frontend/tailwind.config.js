/** Tokens de Contratos (P17). Paleta del PRD: fondo blanco, texto gris oscuro, azul marino
 *  como acento y semáforo de riesgo (rojo, ámbar, verde). Los nombres de los tokens son los
 *  mismos que en Expedientes para compartir componentes entre los productos de P17. */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        papel: "#F7F8FA",
        superficie: "#FFFFFF",
        tinta: { DEFAULT: "#1F2937", suave: "#374151" },
        mudo: "#6B7280",
        linea: "#E5E7EB",
        sello: { DEFAULT: "#1E3A5F", hondo: "#152C49", claro: "#E8EEF5" },
        plazo: { DEFAULT: "#B42318", claro: "#FDECEA" },
        aviso: { DEFAULT: "#B45309", claro: "#FEF3C7" },
        hecho: { DEFAULT: "#15803D", claro: "#E7F6EC" },
        resaltado: "#FFF0A3",
      },
      fontFamily: {
        sans: ['"Atkinson Hyperlegible"', "system-ui", "sans-serif"],
        titulo: ['"Bricolage Grotesque Variable"', '"Atkinson Hyperlegible"', "sans-serif"],
        contrato: ['"Source Serif 4 Variable"', "Georgia", "serif"],
      },
      borderRadius: { sm: "4px", DEFAULT: "6px", md: "8px", lg: "12px" },
      boxShadow: { hoja: "0 1px 0 #E5E7EB, 0 8px 24px -16px rgba(31,41,55,.25)" },
    },
  },
  plugins: [],
};
