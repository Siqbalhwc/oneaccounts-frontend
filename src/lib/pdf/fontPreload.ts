// Loads the bundled Urdu/Arabic PDF font a few seconds after the dashboard opens,
// so the first PDF a person prints already has it. Imported once by the dashboard layout.
import { unicodeFontsReady } from "./unicodeText"

if (typeof window !== "undefined") {
  setTimeout(() => { void unicodeFontsReady() }, 3000)
}
