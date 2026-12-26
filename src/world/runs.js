import {pisteLayer,features} from './region.js';
import {prepareRuns} from './approach.js';

export const preparedRuns=()=>prepareRuns(pisteLayer.runs,features);
