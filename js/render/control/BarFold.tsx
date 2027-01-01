import React from "react";
import {ChevronDown, ChevronLeft, ChevronRight, ChevronUp} from "react-bootstrap-icons";
import {TextKey, tr} from "../../common/i18n";
import {Remembered} from "../ui/Remembered";

export type Bar = 'left' | 'right' | 'top';

/** The bars around the scope and the tools which are folded away. */
export const foldedBars = new Remembered<Bar[]>(
    'flux-folded-bars',
    (stored) => (['left', 'right', 'top'] as Bar[]).filter((bar) => Array.isArray(stored) && stored.includes(bar)),
);

const LABELS: { [bar in Bar]: { hide: TextKey, show: TextKey } } = {
    left: {hide: 'Hide the left bar', show: 'Show the left bar'},
    right: {hide: 'Hide the right bar', show: 'Show the right bar'},
    top: {hide: 'Hide the top bar', show: 'Show the top bar'},
};

/** Narrow strip beside a bar that folds it away. It stays at the edge of the window to get the bar back. */
export function BarFold({bar}: { bar: Bar }) {
    const folded = foldedBars.value.includes(bar);
    const label = tr(folded ? LABELS[bar].show : LABELS[bar].hide);
    const icons = {
        left: folded ? <ChevronRight/> : <ChevronLeft/>,
        right: folded ? <ChevronLeft/> : <ChevronRight/>,
        top: folded ? <ChevronDown/> : <ChevronUp/>,
    };
    return <button
        type={'button'}
        className={'fx-fold ' + bar}
        title={label}
        aria-label={label}
        aria-expanded={!folded}
        // Keeps the focus where it is, otherwise the space bar would fold instead of starting a show
        onMouseDown={(ev) => ev.preventDefault()}
        onClick={() => foldedBars.set(
            folded ? foldedBars.value.filter((b) => b !== bar) : [...foldedBars.value, bar],
        )}
    ><span>{icons[bar]}</span></button>;
}
