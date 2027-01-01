import React from "react";

/** A sentence in which everything between `backticks` is shown as code. */
export function CodeText({text}: { text: string }) {
    return <>{text.split('`').map((part, i) => i % 2 ? <code key={i}>{part}</code> : part)}</>;
}
