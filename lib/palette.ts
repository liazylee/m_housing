// Single source for brand and chart colors. Imported by tailwind.config.ts
// (design tokens) and the chart components (SVG fills), so the two never drift.
// Dark "tech" theme: every token is chosen against the abyss/paper surfaces.
export const palette = {
  // Near-white blue-tinted foreground; /70 and /50 tints are the secondary inks.
  ink: "#e6edf7",
  // Neon cyan primary accent (buttons, focus, active states).
  moss: "#22d3ee",
  // Rose danger tone; readable on its 15% tint over paper.
  clay: "#fb7185",
  // Elevated opaque surface for floating layers (chart tooltips, dropdowns).
  oat: "#18253e",
  // Panel surface (glass cards sit on abyss at ~80% of this).
  paper: "#101b31",
  // Page background; also the text color on bright accent fills.
  abyss: "#060b16",
  // Medium-severity flag tone (WCAG AA on its 10% tint over paper).
  amber: "#fbbf24",
  // Chart series colors validated (CVD + contrast) against the paper surface.
  chartBlue: "#3987e5",
  chartOrange: "#d95926",
  chartViolet: "#a78bfa"
};
