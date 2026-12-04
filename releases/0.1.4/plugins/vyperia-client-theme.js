// @description Port to Discord Phoenix (Rust). Original by Nuckyz (https://discord.com/users/235834946571337729).
// @author Vyperia
// @version 0.1.0
// @enabled false

const opts = phoenix.settings.define({
  color: { title: "Theme color (hex)", type: "text", default: "#5865F2", onChange: () => apply() },
  base: {
    title: "Base appearance", type: "select", default: "dark",
    options: [{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }],
    onChange: () => apply(),
  },
});

function mix(rgb          , base        , share        ) {
  return "#" + rgb.map(c => Math.round(base + (c - base) * share).toString(16).padStart(2, "0")).join("");
}

function apply() {
  const themes = phoenix.themes;
  if (!themes?.supported()) return;
  const color = opts.color.trim().replace(/^#/, "");
  if (!/^[\da-f]{6}$/i.test(color)) {
    phoenix.ui.toast("Enter a six-digit hex color");
    return;
  }
  const rgb = [0, 2, 4].map(pos => parseInt(color.slice(pos, pos + 2), 16));
  const base = opts.base === "light" ? 255 : 16;
  themes.setCss(":root {\n"
    + "  --bg-primary: " + mix(rgb, base, 0.13) + ";\n"
    + "  --bg-secondary: " + mix(rgb, base, 0.2) + ";\n"
    + "  --bg-tertiary: " + mix(rgb, base, 0.27) + ";\n"
    + "  --bg-elevated: " + mix(rgb, base, 0.33) + ";\n"
    + "  --accent-color: #" + color + ";\n"
    + "}");
}

apply();
phoenix.onUnload(() => phoenix.themes?.clear());
