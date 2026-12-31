import React from "react";

export interface RecordButtonProps {
    active: boolean;
    onClick: () => any;
    id?: string;
    disabled?: boolean;
    children: React.ReactNode;
}

/** Any button that starts and stops a recording, whatever is being recorded. */
export function RecordButton({active, children, ...rest}: RecordButtonProps) {
    return <button type={'button'} className={'btn btn-secondary btn-sm fx-rec'} aria-pressed={active} {...rest}>
        <span className={'fx-rec-dot'}/> {children}
    </button>;
}
