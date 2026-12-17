// v398 (17/12) : noms d'exercices regroupés sans confondre deux mouvements différents.
import assert from 'node:assert';
import { exerciseGroup, sameExercise } from '../integrations/sport-coach.js';
assert(sameExercise('Seated Cable Rows', 'Tirage poulie basse assis'));
assert(sameExercise('Wide-Grip Lat Pulldown', 'Tirage poulie haute'));
assert(!sameExercise('Extension derrière la tête', 'Extension triceps poulie haute corde'));
assert(!sameExercise('Tirage triceps barre droite', 'Extension triceps poulie haute corde'));
assert(!sameExercise('Tractions assistées (machine)', 'Tractions'));
assert.equal(exerciseGroup('Curl barre'), null);
console.log('forme v398 ok'); process.exit(0);
