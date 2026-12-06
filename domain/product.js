import { sample } from './sample.js';
import { speakerSample } from './speaker-sample.js';
import { calibrate } from './pipeline.js';
import { views } from './views.js';
import { speakerViews } from './speaker-views.js';
export const product = { sample, speakerSample, load: calibrate, views: [...views, ...speakerViews] };
