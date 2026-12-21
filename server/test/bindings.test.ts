/**
 * The client's bindings in client/src/module_bindings are written in the shape
 * `spacetime generate` produces. This guards against them drifting from the
 * module: every public table must have the same columns, in the same order,
 * with the same types.
 */
import { describe, expect, it } from 'vitest';
import * as server from '../src/schema';
import * as client from '../../client/src/module_bindings/index';

const pairs = [
  ['world', server.world, client.WorldRow],
  ['being', server.being, client.BeingRow],
  ['genome', server.genome, client.GenomeRow],
  ['food', server.food, client.FoodRow],
  ['piece', server.piece, client.PieceRow],
  ['site', server.site, client.SiteRow],
  ['design', server.design, client.DesignRow],
  ['bond', server.bond, client.BondRow],
  ['memory', server.memory, client.MemoryRow],
  ['thought', server.thought, client.ThoughtRow],
  ['speech', server.speech, client.SpeechRow],
  ['brood', server.brood, client.BroodRow],
  ['petition', server.petition, client.PetitionRow],
  ['grant', server.grant, client.GrantRow],
  ['made', server.made, client.MadeRow],
  ['chronicle', server.chronicle, client.ChronicleRow],
  ['stat', server.stat, client.StatRow],
  ['intent', server.intent, client.IntentRow],
  ['wayfarer', server.wayfarer, client.WayfarerRow],
] as const;

describe('client bindings', () => {
  for (const [name, tables, row] of pairs) {
    it(`${name} matches the module`, () => {
      expect(JSON.stringify(row.algebraicType)).toBe(JSON.stringify(tables.rowType.algebraicType));
    });
  }
});
