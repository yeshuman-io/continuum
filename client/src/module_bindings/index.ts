// Client bindings for the Continuum SpacetimeDB module.
//
// Hand-written in the same shape `spacetime generate` produces, so the client
// builds before you have the CLI installed. After changing tables or reducers in
// ../../../server/src, regenerate with `npm run generate` in server/ (that
// overwrites this folder) or keep this file in sync by hand.
//
// Column order and types MUST match server/src/schema.ts exactly.

/* eslint-disable */
import {
  DbConnectionBuilder as __DbConnectionBuilder,
  DbConnectionImpl as __DbConnectionImpl,
  SubscriptionBuilderImpl as __SubscriptionBuilderImpl,
  convertToAccessorMap as __convertToAccessorMap,
  makeQueryBuilder as __makeQueryBuilder,
  procedures as __procedures,
  reducerSchema as __reducerSchema,
  reducers as __reducers,
  schema as __schema,
  t as __t,
  table as __table,
  type DbConnectionConfig as __DbConnectionConfig,
  type EventContextInterface as __EventContextInterface,
  type Infer as __Infer,
  type QueryBuilder as __QueryBuilder,
  type RemoteModule as __RemoteModule,
  type SubscriptionHandleImpl as __SubscriptionHandleImpl,
} from 'spacetimedb';

export const WorldRow = __t.row({
  id: __t.u32().primaryKey(),
  tick: __t.u32(),
  nextId: __t.u32(),
  ventPhase: __t.f32(),
  paused: __t.bool(),
  maxGeneration: __t.u32(),
  maxParts: __t.u32(),
  milestones: __t.string(),
});
export type World = __Infer<typeof WorldRow>;

export const BeingRow = __t.row({
  id: __t.u32().primaryKey(),
  x: __t.f32(), y: __t.f32(), z: __t.f32(),
  energy: __t.f32(),
});
export type Being = __Infer<typeof BeingRow>;

export const GenomeRow = __t.row({
  beingId: __t.u32().primaryKey(),
  parentId: __t.u32(),
  generation: __t.u32(),
  born: __t.u32(),
  hue: __t.f32(),
  dna: __t.string(),
});
export type GenomeRowT = __Infer<typeof GenomeRow>;

export const FoodRow = __t.row({
  id: __t.u32().primaryKey(),
  x: __t.f32(), y: __t.f32(), z: __t.f32(),
  energy: __t.f32(),
});
export type Food = __Infer<typeof FoodRow>;

export const PieceRow = __t.row({
  id: __t.u32().primaryKey(),
  shape: __t.string(),
  x: __t.f32(), y: __t.f32(), z: __t.f32(),
  qx: __t.f32(), qy: __t.f32(), qz: __t.f32(), qw: __t.f32(),
  sx: __t.f32(), sy: __t.f32(), sz: __t.f32(),
  hue: __t.f32(),
  builderId: __t.u32(),
  placed: __t.u32(),
  restsOn: __t.u32(),
});
export type PieceRowT = __Infer<typeof PieceRow>;

export const SiteRow = __t.row({
  id: __t.u32().primaryKey(),
  x: __t.f32(), z: __t.f32(),
  yaw: __t.f32(),
  hue: __t.f32(),
  founderId: __t.u32(),
  founded: __t.u32(),
  recipe: __t.string(),
  progress: __t.u32(),
  funded: __t.f32(),
  lastWorked: __t.u32(),
  done: __t.u32(),
  pieceIds: __t.string(),
});
export type SiteRowT = __Infer<typeof SiteRow>;

export const DesignRow = __t.row({
  beingId: __t.u32().primaryKey(),
  hue: __t.f32(),
  asked: __t.u32(),
  brief: __t.string(),
  proposal: __t.string(),
  recipe: __t.string(),
  tier: __t.u8(),
  mind: __t.string(),
  note: __t.string(),
  answered: __t.u32(),
  site: __t.u32(),
});
export type DesignRowT = __Infer<typeof DesignRow>;

export const BondRow = __t.row({
  id: __t.u32().primaryKey(),
  a: __t.u32(),
  b: __t.u32(),
  made: __t.u32(),
});
export type BondRowT = __Infer<typeof BondRow>;

export const MemoryRow = __t.row({
  beingId: __t.u32().primaryKey(),
  mind: __t.string(),
});
export type MemoryRowT = __Infer<typeof MemoryRow>;

export const ThoughtRow = __t.row({
  beingId: __t.u32().primaryKey(),
  hue: __t.f32(),
  asked: __t.u32(),
  question: __t.string(),
  local: __t.string(),
  localSure: __t.f32(),
  reply: __t.string(),
  choice: __t.string(),
  rung: __t.u8(),
  mind: __t.string(),
  sure: __t.f32(),
  note: __t.string(),
  answered: __t.u32(),
});
export type ThoughtRowT = __Infer<typeof ThoughtRow>;

export const SpeechRow = __t.row({
  beingId: __t.u32().primaryKey(),
  hue: __t.f32(),
  asked: __t.u32(),
  generation: __t.u32(),
  event: __t.string(),
  words: __t.string(),
  said: __t.string(),
  mind: __t.string(),
  answered: __t.u32(),
});
export type SpeechRowT = __Infer<typeof SpeechRow>;

export const BroodRow = __t.row({
  beingId: __t.u32().primaryKey(),
  hue: __t.f32(),
  asked: __t.u32(),
  generation: __t.u32(),
  brief: __t.string(),
  reply: __t.string(),
  design: __t.string(),
  mind: __t.string(),
  answered: __t.u32(),
  young: __t.u32(),
});
export type BroodRowT = __Infer<typeof BroodRow>;

export const PetitionRow = __t.row({
  id: __t.u32().primaryKey(),
  tick: __t.u32(),
  beingId: __t.u32(),
  hue: __t.f32(),
  generation: __t.u32(),
  siteId: __t.u32(),
  x: __t.f32(),
  z: __t.f32(),
  need: __t.string(),
  brief: __t.string(),
  status: __t.string(),
  reply: __t.string(),
  answer: __t.string(),
  mind: __t.string(),
  answered: __t.u32(),
  grantId: __t.u32(),
  times: __t.u32(),
});
export type PetitionRowT = __Infer<typeof PetitionRow>;

export const GrantRow = __t.row({
  id: __t.u32().primaryKey(),
  slot: __t.u8(),
  tick: __t.u32(),
  primitive: __t.string(),
  name: __t.string(),
  spec: __t.string(),
  petitionId: __t.u32(),
  petitioner: __t.u32(),
  hue: __t.f32(),
  x: __t.f32(),
  z: __t.f32(),
  mind: __t.string(),
  status: __t.string(),
  bearers: __t.u32(),
  peak: __t.u32(),
  lineages: __t.u32(),
  firstBearer: __t.u32(),
  lastBorne: __t.u32(),
});
export type GrantRowT = __Infer<typeof GrantRow>;

export const MadeRow = __t.row({
  id: __t.u32().primaryKey(),
  kind: __t.string(),
  plan: __t.string(),
  x: __t.f32(), y: __t.f32(), z: __t.f32(),
  heading: __t.f32(),
  energy: __t.f32(),
  wear: __t.f32(),
  hue: __t.f32(),
  lamp: __t.string(),
  born: __t.u32(),
  state: __t.string(),
  gen: __t.u32(),
  parent: __t.u32(),
  data: __t.string(),
});
export type MadeRowT = __Infer<typeof MadeRow>;

export const ChronicleRow = __t.row({
  id: __t.u64().primaryKey(),
  tick: __t.u32(),
  kind: __t.string(),
  text: __t.string(),
  beingId: __t.u32(),
});
export type Chronicle = __Infer<typeof ChronicleRow>;

export const StatRow = __t.row({
  tick: __t.u32().primaryKey(),
  population: __t.u32(),
  food: __t.u32(),
  meanParts: __t.f32(),
  maxGeneration: __t.u32(),
  species: __t.u32(),
  predators: __t.u32(),
  producers: __t.u32(),
});
export type Stat = __Infer<typeof StatRow>;

export const IntentRow = __t.row({
  beingId: __t.u32().primaryKey(),
  thrustX: __t.f32(), thrustY: __t.f32(), thrustZ: __t.f32(),
  reproduce: __t.bool(),
  tier: __t.u8(),
  expiresTick: __t.u32(),
  note: __t.string(),
});

export const WayfarerRow = __t.row({
  identity: __t.identity().primaryKey(),
  x: __t.f32(), y: __t.f32(), z: __t.f32(),
  yaw: __t.f32(),
  hue: __t.f32(),
  form: __t.u8(),
  shine: __t.bool(),
  light: __t.f32(),
  lightTick: __t.u32(),
  seen: __t.u32(),
});
export type WayfarerRowT = __Infer<typeof WayfarerRow>;

const tablesSchema = __schema({
  world: __table({ name: 'world', public: true }, WorldRow),
  being: __table({ name: 'being', public: true }, BeingRow),
  genome: __table({ name: 'genome', public: true }, GenomeRow),
  food: __table({ name: 'food', public: true }, FoodRow),
  piece: __table({ name: 'piece', public: true }, PieceRow),
  site: __table({ name: 'site', public: true }, SiteRow),
  design: __table({ name: 'design', public: true }, DesignRow),
  bond: __table({ name: 'bond', public: true }, BondRow),
  memory: __table({ name: 'memory', public: true }, MemoryRow),
  thought: __table({ name: 'thought', public: true }, ThoughtRow),
  speech: __table({ name: 'speech', public: true }, SpeechRow),
  brood: __table({ name: 'brood', public: true }, BroodRow),
  petition: __table({ name: 'petition', public: true }, PetitionRow),
  grant: __table({ name: 'grant', public: true }, GrantRow),
  made: __table({ name: 'made', public: true }, MadeRow),
  chronicle: __table({ name: 'chronicle', public: true }, ChronicleRow),
  stat: __table({ name: 'stat', public: true }, StatRow),
  intent: __table({ name: 'intent', public: true }, IntentRow),
  wayfarer: __table({ name: 'wayfarer', public: true }, WayfarerRow),
});

const reducersSchema = __reducers(
  __reducerSchema('reset', {}),
  __reducerSchema('pause', { paused: __t.bool() }),
  __reducerSchema('intend', {
    beingId: __t.u32(), thrustX: __t.f32(), thrustY: __t.f32(), thrustZ: __t.f32(),
    reproduce: __t.bool(), tier: __t.u8(), ttlTicks: __t.u32(), note: __t.string(),
  }),
  __reducerSchema('propose', { beingId: __t.u32(), proposal: __t.string() }),
  __reducerSchema('resolve', { beingId: __t.u32(), asked: __t.u32(), reply: __t.string() }),
  __reducerSchema('wander', { x: __t.f32(), y: __t.f32(), z: __t.f32(), yaw: __t.f32(), hue: __t.f32(), form: __t.u8(), shine: __t.bool() }),
  __reducerSchema('act', { kind: __t.string(), x: __t.f32(), y: __t.f32(), z: __t.f32(), target: __t.u32() }),
);

const proceduresSchema = __procedures();

const REMOTE_MODULE = {
  versionInfo: { cliVersion: '2.18.0' as const },
  tables: tablesSchema.schemaType.tables,
  reducers: reducersSchema.reducersType.reducers,
  ...proceduresSchema,
} satisfies __RemoteModule<typeof tablesSchema.schemaType, typeof reducersSchema.reducersType, typeof proceduresSchema>;

export const tables: __QueryBuilder<typeof tablesSchema.schemaType> = __makeQueryBuilder(tablesSchema.schemaType);
export const reducers = __convertToAccessorMap(reducersSchema.reducersType.reducers);

export type EventContext = __EventContextInterface<typeof REMOTE_MODULE>;
export type SubscriptionHandle = __SubscriptionHandleImpl<typeof REMOTE_MODULE>;

export class SubscriptionBuilder extends __SubscriptionBuilderImpl<typeof REMOTE_MODULE> {}
export class DbConnectionBuilder extends __DbConnectionBuilder<DbConnection> {}
export class DbConnection extends __DbConnectionImpl<typeof REMOTE_MODULE> {
  static builder = (): DbConnectionBuilder =>
    new DbConnectionBuilder(REMOTE_MODULE, (config: __DbConnectionConfig<typeof REMOTE_MODULE>) => new DbConnection(config));
  override subscriptionBuilder = (): SubscriptionBuilder => new SubscriptionBuilder(this);
}
