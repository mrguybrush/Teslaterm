import React from "react";
import {createRoot} from "react-dom/client";
import {setLanguage} from "../common/i18n";
import {ElectronIPC} from "./ipc/ElectronIPC";
import {setIPC} from "./ipc/IPCProvider";
import {Visualizer} from "./visualizer/Visualizer";

setIPC(new ElectronIPC());
const language = new URLSearchParams(window.location.search).get('lang') === 'de' ? 'de' : 'en';
setLanguage(language);
document.documentElement.lang = language;
window.addEventListener('DOMContentLoaded', () => {
    createRoot(document.getElementById('root')).render(<Visualizer/>);
});
