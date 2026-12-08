import { sample } from './sample.js';
import { calibrate } from './pipeline.js';
import { views } from './views.js';
import { auditionControls } from './audition-controls.js';
export const product = { sample, load: calibrate, views, controls: (state) => auditionControls(state.result, state) };
