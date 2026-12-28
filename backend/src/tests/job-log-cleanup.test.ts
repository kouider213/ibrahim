import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cutoff } from '../integrations/job-log-cleanup.js';
const now = Date.parse('2026-12-28T10:00:00Z');
test('tâche récente : seuls les passages de plus de 30 jours partent', () => { assert.equal(cutoff('2026-12-28T09:59:00Z', now), '2026-11-28T10:00:00.000Z'); });
test('tâche rare : dernier passage ancien → rien n\'est effacé', () => { assert.equal(cutoff('2026-10-15T09:00:00Z', now), null); });
test('jamais lancée ou date illisible → rien', () => { assert.equal(cutoff(null, now), null); assert.equal(cutoff('abc', now), null); });
