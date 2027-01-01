import {init} from './App';
import {ElectronIPC} from "./ipc/ElectronIPC";
import {setIPC} from "./ipc/IPCProvider";

setIPC(new ElectronIPC());
init();
