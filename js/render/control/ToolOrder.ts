import {Remembered} from "../ui/Remembered";

/** Names of the tools in the order chosen by the user, empty until something was moved. */
export const toolOrder = new Remembered<string[]>(
    'flux-tool-order',
    (stored) => Array.isArray(stored) ? stored.filter((name) => typeof name === 'string') : [],
);

/** Tools the order does not know, such as those added in a later version, stay behind the one they normally follow. */
export function applyOrder<T extends { name: string }>(tools: T[], order: string[]): T[] {
    const result = order
        .filter((name, i) => order.indexOf(name) === i)
        .map((name) => tools.find((tool) => tool.name === name))
        .filter((tool) => tool !== undefined);
    tools.forEach((tool, i) => {
        if (!result.includes(tool)) {
            result.splice(i > 0 ? result.indexOf(tools[i - 1]) + 1 : 0, 0, tool);
        }
    });
    return result;
}
