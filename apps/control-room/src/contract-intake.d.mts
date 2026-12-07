import type {Job} from './mission-trial';
export function textContracts(text:string):Job[];
export type OCRReader={read(file:File,onProgress?:undefined,layout?:'line'|'block'|'counter'):Promise<{text:string}>;close():Promise<void>};
export function createOCRReader(language:'eng'|'kor'):OCRReader;

export {reviewReceipt} from './receipt-edit.mjs';
