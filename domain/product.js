import { sample } from './sample.js';
import { calibrate } from './pipeline.js';
import { views } from './views.js';
import { solveZoneTrial } from './zone-trial.js';
export const product = { sample, load: calibrate, views, solveZoneTrial };
