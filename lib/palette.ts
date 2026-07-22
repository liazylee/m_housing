// Single source for brand and chart colors. Imported by tailwind.config.ts
// (design tokens) and the chart components (SVG fills), so the two never drift.
export const palette = {
  ink: "#18211f",
  moss: "#2d5a4f",
  clay: "#b65f3b",
  oat: "#f4efe6",
  paper: "#fffaf2",
  // Medium-severity flag tone (WCAG AA on its 10% tint over paper).
  amber: "#8a6a1a",
  // Chart series colors validated (CVD + contrast) against the paper surface.
  chartBlue: "#2a78d6",
  chartOrange: "#eb6834"
};
