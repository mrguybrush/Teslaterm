import {CSSProperties} from "react";

/** Style for a range input telling the stylesheet how far to draw its filled part. */
export function fillStyle(value: number, min: number, max: number): CSSProperties {
    const fraction = max > min ? Math.max(0, Math.min(1, (value - min) / (max - min))) : 0;
    return {'--fill': fraction} as CSSProperties;
}
