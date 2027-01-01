import React from "react";
import {createPortal} from "react-dom";

export interface ContextMenuProps {
    // Where the mouse was clicked, relative to the window
    x: number;
    y: number;
    close: () => any;
    children: React.ReactNode;
}

/** A menu at the mouse. Any click, also on one of its entries, closes it. */
export class ContextMenu extends React.Component<ContextMenuProps> {
    private readonly menuRef = React.createRef<HTMLDivElement>();

    public componentDidMount() {
        const menu = this.menuRef.current;
        const {height, width} = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(0, Math.min(this.props.x, window.innerWidth - width - 4))}px`;
        menu.style.top = `${Math.max(0, Math.min(this.props.y, window.innerHeight - height - 4))}px`;
        menu.querySelector<HTMLElement>('button:not(:disabled)')?.focus();
        window.addEventListener('pointerdown', this.onPointerDown, true);
        window.addEventListener('keydown', this.onKeyDown, true);
        window.addEventListener('wheel', this.props.close, true);
        window.addEventListener('resize', this.props.close);
        window.addEventListener('blur', this.props.close);
    }

    public componentWillUnmount() {
        window.removeEventListener('pointerdown', this.onPointerDown, true);
        window.removeEventListener('keydown', this.onKeyDown, true);
        window.removeEventListener('wheel', this.props.close, true);
        window.removeEventListener('resize', this.props.close);
        window.removeEventListener('blur', this.props.close);
    }

    public render() {
        return createPortal(<div
            className={'dropdown-menu show fx-context-menu'}
            ref={this.menuRef}
            onClick={this.props.close}
            // Space and the like belong to the menu and not to the page behind it
            onKeyDown={(ev) => ev.stopPropagation()}
        >{this.props.children}</div>, document.body);
    }

    private readonly onPointerDown = (ev: PointerEvent) => {
        if (!this.menuRef.current.contains(ev.target as Node)) {
            this.props.close();
        }
    }

    private readonly onKeyDown = (ev: KeyboardEvent) => {
        if (ev.key === 'Escape' || ev.key === 'Tab') {
            ev.preventDefault();
            ev.stopPropagation();
            this.props.close();
        }
    }
}
