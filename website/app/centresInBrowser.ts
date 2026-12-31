import { centresFile } from './centresFile';
import { fileInBrowser } from './fileInBrowser';

/** Every dive centre. */
export const loadCentres = fileInBrowser('/centres.json', centresFile);
