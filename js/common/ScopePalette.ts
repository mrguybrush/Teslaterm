/**
 * The scope's trace colours, indexed by trace id.
 *
 * Kept here rather than next to the renderer's scope code because the stored UI config needs the
 * same list: it used to carry its own hard-coded copy in UIConfigHandler, which silently left the
 * palette one colour short of the traces that actually existed, so the newest trace fell back to
 * trace 0's red.
 */
export const DEFAULT_TRACE_COLORS: string[] = [
    // Chosen for the dark scope glass and checked for colour-blind separation between neighbours,
    // so the order matters: swapping two entries can put a pair next to each other that looks alike.
    "#d97b3f",
    "#3d95d6",
    "#b1971c",
    "#a96ad6",
    "#21a07c",
    // Trace 5 is the Ontime_eff curve derived from its dial (see DerivedTelemetry).
    "#6f7ce6",
    // NUM_TRACES in Oscilloscope.tsx allows one more than the firmware currently assigns, so this
    // last slot has a colour of its own ready rather than repeating the first if it is ever used.
    "#e2618c",
];

// The scope is drawn as a dark instrument glass in both themes.
export const DEFAULT_SCOPE_BACKGROUND = "#0b0f0e";
export const DEFAULT_SCOPE_GRID_LINE = "#22302c";
