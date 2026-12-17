// AZAHAR - the ordered list of content modules that make up the level.
import * as look from './look.js';
import * as sky from './sky.js';
import * as midcity from './midcity.js';
import * as streetA from './street_a.js';
import * as streetB from './street_b.js';
import * as streetC from './street_c.js';
import * as streetscape from './streetscape.js';
import * as people from './people.js';

/** @type {{id: string, mod: {build: Function}}[]} */
export const MODULES = [
  { id: 'look', mod: look },
  { id: 'sky', mod: sky },
  { id: 'midcity', mod: midcity },
  { id: 'street_a', mod: streetA },
  { id: 'street_b', mod: streetB },
  { id: 'street_c', mod: streetC },
  { id: 'streetscape', mod: streetscape },
  { id: 'people', mod: people },
];
