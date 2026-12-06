import { sample } from './sample.js';
import { calibrate } from './pipeline.js';
import { views } from './views.js';
export const product = { sample, load: calibrate, views };
export { dualProduct } from './dual-product.js';
