/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        cinema: {
          dark: "#0c0b10",
          card: "#18171f",
          surface: "#22202c",
          border: "#312e3e",
          accent: "#e5a93b",
        },
      },
      animation: {
        shake: "shake 0.6s cubic-bezier(.36,.07,.19,.97) both",
        "paper-drop": "paperDrop 0.8s cubic-bezier(0.25, 1, 0.5, 1) forwards",
        unfold: "unfold 0.7s cubic-bezier(0.16, 1, 0.3, 1) forwards",
        fadeIn: "fadeIn 0.25s ease-out forwards",
      },
      keyframes: {
        shake: {
          "10%, 90%": { transform: "translate3d(-2px, 0, 0) rotate(-2deg)" },
          "20%, 80%": { transform: "translate3d(4px, 0, 0) rotate(3deg)" },
          "30%, 50%, 70%": { transform: "translate3d(-6px, 0, 0) rotate(-4deg)" },
          "40%, 60%": { transform: "translate3d(6px, 0, 0) rotate(4deg)" },
        },
        paperDrop: {
          "0%": { transform: "translateY(-80px) scale(1) rotate(-15deg)", opacity: "0" },
          "35%": { transform: "translateY(-15px) scale(0.95) rotate(8deg)", opacity: "1" },
          "80%": { transform: "translateY(35px) scale(0.55) rotate(-5deg)", opacity: "0.85" },
          "100%": { transform: "translateY(70px) scale(0) rotate(0deg)", opacity: "0" },
        },
        unfold: {
          "0%": { transform: "scale(0.88) rotate(-2deg)", opacity: "0" },
          "70%": { transform: "scale(1.02) rotate(0.5deg)", opacity: "1" },
          "100%": { transform: "scale(1) rotate(0deg)", opacity: "1" },
        },
        fadeIn: {
          "0%": { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
    },
  },
  plugins: [],
};
